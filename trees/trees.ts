// Trees — complete interview implementation (TypeScript).
//
// Run:      npx ts-node trees/trees.ts
// Or:       tsc trees/trees.ts && node trees/trees.js

declare const process: { exit(code?: number): void };

class TreeNode {
    val: number;
    left: TreeNode | null;
    right: TreeNode | null;
    constructor(val: number, left: TreeNode | null = null, right: TreeNode | null = null) {
        this.val = val;
        this.left = left;
        this.right = right;
    }
}

class AVLNode {
    val: number;
    height: number;
    left: AVLNode | null;
    right: AVLNode | null;
    constructor(val: number) {
        this.val = val;
        this.height = 1;
        this.left = null;
        this.right = null;
    }
}

// ---------------------------------------------------------------------------
// Build helper (level-order list, null = missing child)
// ---------------------------------------------------------------------------

function buildTreeFromList(values: (number | null)[]): TreeNode | null {
    if (values.length === 0) return null;
    const root = new TreeNode(values[0]!);
    const queue: TreeNode[] = [root];
    let i = 1;
    while (queue.length && i < values.length) {
        const node = queue.shift()!;
        if (values[i] !== null) {
            node.left = new TreeNode(values[i]!);
            queue.push(node.left);
        }
        i++;
        if (i < values.length && values[i] !== null) {
            node.right = new TreeNode(values[i]!);
            queue.push(node.right);
        }
        i++;
    }
    return root;
}

// ---------------------------------------------------------------------------
// Traversals
// ---------------------------------------------------------------------------

function preorder(root: TreeNode | null): number[] {
    if (!root) return [];
    return [root.val, ...preorder(root.left), ...preorder(root.right)];
}

function inorder(root: TreeNode | null): number[] {
    if (!root) return [];
    return [...inorder(root.left), root.val, ...inorder(root.right)];
}

function postorder(root: TreeNode | null): number[] {
    if (!root) return [];
    return [...postorder(root.left), ...postorder(root.right), root.val];
}

function preorderIterative(root: TreeNode | null): number[] {
    const result: number[] = [];
    if (!root) return result;
    const stack: TreeNode[] = [root];
    while (stack.length) {
        const node = stack.pop()!;
        result.push(node.val);
        if (node.right) stack.push(node.right);
        if (node.left) stack.push(node.left);
    }
    return result;
}

function inorderIterative(root: TreeNode | null): number[] {
    const result: number[] = [];
    const stack: TreeNode[] = [];
    let current = root;
    while (current || stack.length) {
        while (current) {
            stack.push(current);
            current = current.left;
        }
        current = stack.pop()!;
        result.push(current.val);
        current = current.right;
    }
    return result;
}

function levelOrder(root: TreeNode | null): number[][] {
    const result: number[][] = [];
    if (!root) return result;
    const queue: TreeNode[] = [root];
    while (queue.length) {
        const level: number[] = [];
        const size = queue.length;
        for (let i = 0; i < size; i++) {
            const node = queue.shift()!;
            level.push(node.val);
            if (node.left) queue.push(node.left);
            if (node.right) queue.push(node.right);
        }
        result.push(level);
    }
    return result;
}

// ---------------------------------------------------------------------------
// BST operations
// ---------------------------------------------------------------------------

function searchBST(root: TreeNode | null, target: number): TreeNode | null {
    if (!root || root.val === target) return root;
    if (target < root.val) return searchBST(root.left, target);
    return searchBST(root.right, target);
}

function insertBST(root: TreeNode | null, val: number): TreeNode {
    if (!root) return new TreeNode(val);
    if (val < root.val) root.left = insertBST(root.left, val);
    else root.right = insertBST(root.right, val);
    return root;
}

function deleteNode(root: TreeNode | null, key: number): TreeNode | null {
    if (!root) return null;
    if (key < root.val) {
        root.left = deleteNode(root.left, key);
    } else if (key > root.val) {
        root.right = deleteNode(root.right, key);
    } else {
        if (!root.left) return root.right;
        if (!root.right) return root.left;
        let successor = root.right;
        while (successor.left) successor = successor.left;
        root.val = successor.val;
        root.right = deleteNode(root.right, successor.val);
    }
    return root;
}

function isValidBST(root: TreeNode | null, low = -Infinity, high = Infinity): boolean {
    if (!root) return true;
    if (root.val <= low || root.val >= high) return false;
    return isValidBST(root.left, low, root.val) &&
           isValidBST(root.right, root.val, high);
}

// ---------------------------------------------------------------------------
// AVL tree
// ---------------------------------------------------------------------------

function avlHeight(n: AVLNode | null): number { return n ? n.height : 0; }
function avlBalance(n: AVLNode | null): number { return n ? avlHeight(n.left) - avlHeight(n.right) : 0; }

function rotateRight(y: AVLNode): AVLNode {
    const x = y.left!;
    const t2 = x.right;
    x.right = y;
    y.left = t2;
    y.height = 1 + Math.max(avlHeight(y.left), avlHeight(y.right));
    x.height = 1 + Math.max(avlHeight(x.left), avlHeight(x.right));
    return x;
}

function rotateLeft(x: AVLNode): AVLNode {
    const y = x.right!;
    const t2 = y.left;
    y.left = x;
    x.right = t2;
    x.height = 1 + Math.max(avlHeight(x.left), avlHeight(x.right));
    y.height = 1 + Math.max(avlHeight(y.left), avlHeight(y.right));
    return y;
}

function avlInsert(root: AVLNode | null, val: number): AVLNode {
    if (!root) return new AVLNode(val);
    if (val < root.val) root.left = avlInsert(root.left, val);
    else if (val > root.val) root.right = avlInsert(root.right, val);
    else return root;

    root.height = 1 + Math.max(avlHeight(root.left), avlHeight(root.right));
    const bal = avlBalance(root);

    if (bal > 1 && val < root.left!.val) return rotateRight(root);
    if (bal < -1 && val > root.right!.val) return rotateLeft(root);
    if (bal > 1 && val > root.left!.val) {
        root.left = rotateLeft(root.left!);
        return rotateRight(root);
    }
    if (bal < -1 && val < root.right!.val) {
        root.right = rotateRight(root.right!);
        return rotateLeft(root);
    }
    return root;
}

function avlInorder(root: AVLNode | null): number[] {
    if (!root) return [];
    return [...avlInorder(root.left), root.val, ...avlInorder(root.right)];
}

// ---------------------------------------------------------------------------
// Trie
// ---------------------------------------------------------------------------

class TrieNode {
    children = new Map<string, TrieNode>();
    isEnd = false;
}

class Trie {
    private root = new TrieNode();

    insert(word: string): void {
        let node = this.root;
        for (const ch of word) {
            if (!node.children.has(ch)) node.children.set(ch, new TrieNode());
            node = node.children.get(ch)!;
        }
        node.isEnd = true;
    }

    search(word: string): boolean {
        let node = this.root;
        for (const ch of word) {
            if (!node.children.has(ch)) return false;
            node = node.children.get(ch)!;
        }
        return node.isEnd;
    }

    startsWith(prefix: string): boolean {
        let node = this.root;
        for (const ch of prefix) {
            if (!node.children.has(ch)) return false;
            node = node.children.get(ch)!;
        }
        return true;
    }
}

// ---------------------------------------------------------------------------
// Segment tree
// ---------------------------------------------------------------------------

class SegmentTree {
    private n: number;
    private tree: number[];

    constructor(nums: number[]) {
        this.n = nums.length;
        this.tree = Array(4 * this.n).fill(0);
        if (this.n) this.build(nums, 1, 0, this.n - 1);
    }

    private build(nums: number[], node: number, left: number, right: number): void {
        if (left === right) {
            this.tree[node] = nums[left];
            return;
        }
        const mid = Math.floor((left + right) / 2);
        this.build(nums, node * 2, left, mid);
        this.build(nums, node * 2 + 1, mid + 1, right);
        this.tree[node] = this.tree[node * 2] + this.tree[node * 2 + 1];
    }

    update(index: number, val: number, node = 1, left = 0, right = this.n - 1): void {
        if (left === right) {
            this.tree[node] = val;
            return;
        }
        const mid = Math.floor((left + right) / 2);
        if (index <= mid) this.update(index, val, node * 2, left, mid);
        else this.update(index, val, node * 2 + 1, mid + 1, right);
        this.tree[node] = this.tree[node * 2] + this.tree[node * 2 + 1];
    }

    query(ql: number, qr: number, node = 1, left = 0, right = this.n - 1): number {
        if (ql > right || qr < left) return 0;
        if (ql <= left && right <= qr) return this.tree[node];
        const mid = Math.floor((left + right) / 2);
        return this.query(ql, qr, node * 2, left, mid) +
               this.query(ql, qr, node * 2 + 1, mid + 1, right);
    }
}

// ---------------------------------------------------------------------------
// Common patterns
// ---------------------------------------------------------------------------

function maxDepth(root: TreeNode | null): number {
    if (!root) return 0;
    return 1 + Math.max(maxDepth(root.left), maxDepth(root.right));
}

function isMirror(left: TreeNode | null, right: TreeNode | null): boolean {
    if (!left && !right) return true;
    if (!left || !right) return false;
    return left.val === right.val &&
           isMirror(left.left, right.right) &&
           isMirror(left.right, right.left);
}

function isSymmetric(root: TreeNode | null): boolean {
    return root ? isMirror(root.left, root.right) : true;
}

function diameterOfBinaryTree(root: TreeNode | null): number {
    let diameter = 0;
    const height = (node: TreeNode | null): number => {
        if (!node) return 0;
        const left = height(node.left);
        const right = height(node.right);
        diameter = Math.max(diameter, left + right);
        return 1 + Math.max(left, right);
    };
    height(root);
    return diameter;
}

function lowestCommonAncestor(root: TreeNode | null, p: TreeNode, q: TreeNode): TreeNode | null {
    if (!root || root === p || root === q) return root;
    const left = lowestCommonAncestor(root.left, p, q);
    const right = lowestCommonAncestor(root.right, p, q);
    if (left && right) return root;
    return left ?? right;
}

function buildTree(preorder: number[], inorder: number[]): TreeNode | null {
    if (preorder.length === 0) return null;
    const inMap = new Map<number, number>();
    inorder.forEach((v, i) => inMap.set(v, i));
    let preIdx = 0;
    const build = (inLeft: number, inRight: number): TreeNode | null => {
        if (inLeft > inRight) return null;
        const rootVal = preorder[preIdx++];
        const root = new TreeNode(rootVal);
        const mid = inMap.get(rootVal)!;
        root.left = build(inLeft, mid - 1);
        root.right = build(mid + 1, inRight);
        return root;
    };
    return build(0, inorder.length - 1);
}

function kthSmallest(root: TreeNode | null, k: number): number {
    const stack: TreeNode[] = [];
    let current = root;
    while (current || stack.length) {
        while (current) {
            stack.push(current);
            current = current.left;
        }
        current = stack.pop()!;
        if (--k === 0) return current.val;
        current = current.right;
    }
    return -1;
}

function serialize(root: TreeNode | null): string {
    const parts: string[] = [];
    const dfs = (node: TreeNode | null): void => {
        if (!node) { parts.push('null'); return; }
        parts.push(String(node.val));
        dfs(node.left);
        dfs(node.right);
    };
    dfs(root);
    return parts.join(',');
}

function deserialize(data: string): TreeNode | null {
    const values = data.split(',');
    let idx = 0;
    const dfs = (): TreeNode | null => {
        const val = values[idx++];
        if (val === 'null') return null;
        const node = new TreeNode(Number(val));
        node.left = dfs();
        node.right = dfs();
        return node;
    };
    return dfs();
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

let allPass = true;

function expect(actual: number[], expected: number[], name: string): void {
    const ok = JSON.stringify(actual) === JSON.stringify(expected);
    if (!ok) allPass = false;
    console.log(`  [${ok ? 'PASS' : 'FAIL'}] ${name}: got [${actual}], expected [${expected}]`);
}

function expectInt(actual: number, expected: number, name: string): void {
    const ok = actual === expected;
    if (!ok) allPass = false;
    console.log(`  [${ok ? 'PASS' : 'FAIL'}] ${name}: got ${actual}, expected ${expected}`);
}

function expectBool(actual: boolean, expected: boolean, name: string): void {
    const ok = actual === expected;
    if (!ok) allPass = false;
    console.log(`  [${ok ? 'PASS' : 'FAIL'}] ${name}: got ${actual}, expected ${expected}`);
}

function expectNull(actual: TreeNode | null, name: string): void {
    const ok = actual === null;
    if (!ok) allPass = false;
    console.log(`  [${ok ? 'PASS' : 'FAIL'}] ${name}: got ${actual ? actual.val : 'null'}, expected null`);
}

console.log('== traversals ==');
// Tree:       1
//            / \
//           2   3
//          / \   \
//         4   5   6
let root = buildTreeFromList([1, 2, 3, 4, 5, null, 6]);
expect(preorder(root), [1, 2, 4, 5, 3, 6], 'preorder');
expect(inorder(root), [4, 2, 5, 1, 3, 6], 'inorder');
expect(postorder(root), [4, 5, 2, 6, 3, 1], 'postorder');
expect(preorderIterative(root), [1, 2, 4, 5, 3, 6], 'preorder iterative');
expect(inorderIterative(root), [4, 2, 5, 1, 3, 6], 'inorder iterative');
expectInt(JSON.stringify(levelOrder(root)) === JSON.stringify([[1], [2, 3], [4, 5, 6]]) ? 1 : 0, 1, 'level order');

console.log('== BST ==');
let bst = buildTreeFromList([8, 3, 10, 1, 6, null, 14, null, null, 4, 7, 13]);
expectInt(searchBST(bst, 6)!.val, 6, 'search found');
expectNull(searchBST(bst, 99), 'search not found');
expectBool(isValidBST(bst), true, 'valid bst');
expectBool(isValidBST(buildTreeFromList([5, 1, 4, null, null, 3, 6])), false, 'invalid bst');
let bst2 = insertBST(buildTreeFromList([2, 1]), 3);
expect(preorder(bst2), [2, 1, 3], 'insert bst');
let bst3 = buildTreeFromList([5, 3, 6, 2, 4, null, 7]);
bst3 = deleteNode(bst3, 3);
expect(inorder(bst3), [2, 4, 5, 6, 7], 'delete with two children');
bst3 = deleteNode(bst3, 5);
expect(inorder(bst3), [2, 4, 6, 7], 'delete root');
expectInt(kthSmallest(buildTreeFromList([3, 1, 4, null, 2]), 3), 3, 'kth smallest');

console.log('== AVL ==');
let avl: AVLNode | null = null;
for (const v of [10, 20, 30, 40, 50, 25]) avl = avlInsert(avl, v);
expect(avlInorder(avl), [10, 20, 25, 30, 40, 50], 'avl inorder sorted');
expectInt(avlHeight(avl), 3, 'avl height ~ log n');

console.log('== trie ==');
const trie = new Trie();
trie.insert('apple');
expectBool(trie.search('apple'), true, 'trie search apple');
expectBool(trie.search('app'), false, 'trie search app (prefix only)');
expectBool(trie.startsWith('app'), true, 'trie starts_with app');
trie.insert('app');
expectBool(trie.search('app'), true, 'trie search app after insert');
expectBool(trie.search('aple'), false, 'trie search aple');

console.log('== segment tree ==');
const seg = new SegmentTree([1, 2, 3, 4, 5, 6, 7, 8]);
expectInt(seg.query(0, 7), 36, 'seg sum all');
expectInt(seg.query(2, 5), 18, 'seg sum 2..5');
seg.update(3, 10);
expectInt(seg.query(0, 7), 42, 'seg sum after update');
expectInt(seg.query(3, 3), 10, 'seg point query');

console.log('== patterns ==');
expectInt(maxDepth(root), 3, 'max depth');
expectBool(isSymmetric(buildTreeFromList([1, 2, 2, 3, 4, 4, 3])), true, 'symmetric true');
expectBool(isSymmetric(buildTreeFromList([1, 2, 2, null, 3, null, 3])), false, 'symmetric false');
expectInt(diameterOfBinaryTree(buildTreeFromList([1, 2, 3, 4, 5])), 3, 'diameter');
const lcaRoot = buildTreeFromList([3, 5, 1, 6, 2, 0, 8, null, null, 7, 4]);
const p5 = lcaRoot!.left;
const p1 = lcaRoot!.right;
const p4 = lcaRoot!.left!.right!.right;
expectInt(lowestCommonAncestor(lcaRoot, p5!, p1!)!.val, 3, 'lca 5,1 -> 3');
expectInt(lowestCommonAncestor(lcaRoot, p5!, p4!)!.val, 5, 'lca 5,4 -> 5');
const rebuilt = buildTree([3, 9, 20, 15, 7], [9, 3, 15, 20, 7]);
expect(preorder(rebuilt), [3, 9, 20, 15, 7], 'build from pre+in');
const ser = serialize(root);
expectBool(ser === '1,2,4,null,null,5,null,null,3,null,6,null,null', true, 'serialize');
expect(preorder(deserialize(ser)), [1, 2, 4, 5, 3, 6], 'deserialize roundtrip');

console.log('');
console.log(allPass ? 'ALL TESTS PASSED' : 'SOME TESTS FAILED');
process.exit(allPass ? 0 : 1);
