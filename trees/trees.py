"""Trees — complete interview implementation (Python).

Run:  python3 trees/trees.py
"""

from collections import deque


class TreeNode:
    def __init__(self, val=0, left=None, right=None):
        self.val = val
        self.left = left
        self.right = right


class AVLNode:
    def __init__(self, val):
        self.val = val
        self.left = None
        self.right = None
        self.height = 1


# ---------------------------------------------------------------------------
# Build helpers
# ---------------------------------------------------------------------------

def build_tree_from_list(values):
    """Build a binary tree from level-order values (None = missing child)."""
    if not values:
        return None
    root = TreeNode(values[0])
    queue = deque([root])
    i = 1
    while queue and i < len(values):
        node = queue.popleft()
        if values[i] is not None:
            node.left = TreeNode(values[i])
            queue.append(node.left)
        i += 1
        if i < len(values) and values[i] is not None:
            node.right = TreeNode(values[i])
            queue.append(node.right)
        i += 1
    return root


# ---------------------------------------------------------------------------
# Traversals
# ---------------------------------------------------------------------------

def preorder(root):
    if not root:
        return []
    return [root.val] + preorder(root.left) + preorder(root.right)


def inorder(root):
    if not root:
        return []
    return inorder(root.left) + [root.val] + inorder(root.right)


def postorder(root):
    if not root:
        return []
    return postorder(root.left) + postorder(root.right) + [root.val]


def preorder_iterative(root):
    if not root:
        return []
    result, stack = [], [root]
    while stack:
        node = stack.pop()
        result.append(node.val)
        if node.right:
            stack.append(node.right)
        if node.left:
            stack.append(node.left)
    return result


def inorder_iterative(root):
    result, stack = [], []
    current = root
    while current or stack:
        while current:
            stack.append(current)
            current = current.left
        current = stack.pop()
        result.append(current.val)
        current = current.right
    return result


def level_order(root):
    if not root:
        return []
    result, queue = [], deque([root])
    while queue:
        level = []
        for _ in range(len(queue)):
            node = queue.popleft()
            level.append(node.val)
            if node.left:
                queue.append(node.left)
            if node.right:
                queue.append(node.right)
        result.append(level)
    return result


# ---------------------------------------------------------------------------
# BST operations
# ---------------------------------------------------------------------------

def search_bst(root, target):
    if not root or root.val == target:
        return root
    if target < root.val:
        return search_bst(root.left, target)
    return search_bst(root.right, target)


def insert_bst(root, val):
    if not root:
        return TreeNode(val)
    if val < root.val:
        root.left = insert_bst(root.left, val)
    else:
        root.right = insert_bst(root.right, val)
    return root


def delete_node(root, key):
    if not root:
        return None
    if key < root.val:
        root.left = delete_node(root.left, key)
    elif key > root.val:
        root.right = delete_node(root.right, key)
    else:
        if not root.left:
            return root.right
        if not root.right:
            return root.left
        successor = root.right
        while successor.left:
            successor = successor.left
        root.val = successor.val
        root.right = delete_node(root.right, successor.val)
    return root


def is_valid_bst(root, low=float('-inf'), high=float('inf')):
    if not root:
        return True
    if not (low < root.val < high):
        return False
    return (is_valid_bst(root.left, low, root.val) and
            is_valid_bst(root.right, root.val, high))


# ---------------------------------------------------------------------------
# AVL tree
# ---------------------------------------------------------------------------

def _height(node):
    return node.height if node else 0


def _balance(node):
    return _height(node.left) - _height(node.right) if node else 0


def _rotate_right(y):
    x = y.left
    t2 = x.right
    x.right = y
    y.left = t2
    y.height = 1 + max(_height(y.left), _height(y.right))
    x.height = 1 + max(_height(x.left), _height(x.right))
    return x


def _rotate_left(x):
    y = x.right
    t2 = y.left
    y.left = x
    x.right = t2
    x.height = 1 + max(_height(x.left), _height(x.right))
    y.height = 1 + max(_height(y.left), _height(y.right))
    return y


def avl_insert(root, val):
    if not root:
        return AVLNode(val)
    if val < root.val:
        root.left = avl_insert(root.left, val)
    elif val > root.val:
        root.right = avl_insert(root.right, val)
    else:
        return root

    root.height = 1 + max(_height(root.left), _height(root.right))
    bal = _balance(root)

    if bal > 1 and val < root.left.val:
        return _rotate_right(root)
    if bal < -1 and val > root.right.val:
        return _rotate_left(root)
    if bal > 1 and val > root.left.val:
        root.left = _rotate_left(root.left)
        return _rotate_right(root)
    if bal < -1 and val < root.right.val:
        root.right = _rotate_right(root.right)
        return _rotate_left(root)
    return root


def avl_inorder(root):
    if not root:
        return []
    return avl_inorder(root.left) + [root.val] + avl_inorder(root.right)


# ---------------------------------------------------------------------------
# Trie
# ---------------------------------------------------------------------------

class TrieNode:
    def __init__(self):
        self.children = {}
        self.is_end = False


class Trie:
    def __init__(self):
        self.root = TrieNode()

    def insert(self, word):
        node = self.root
        for ch in word:
            if ch not in node.children:
                node.children[ch] = TrieNode()
            node = node.children[ch]
        node.is_end = True

    def search(self, word):
        node = self.root
        for ch in word:
            if ch not in node.children:
                return False
            node = node.children[ch]
        return node.is_end

    def starts_with(self, prefix):
        node = self.root
        for ch in prefix:
            if ch not in node.children:
                return False
            node = node.children[ch]
        return True


# ---------------------------------------------------------------------------
# Segment tree
# ---------------------------------------------------------------------------

class SegmentTree:
    def __init__(self, nums):
        self.n = len(nums)
        self.tree = [0] * (4 * self.n)
        if self.n:
            self._build(nums, 1, 0, self.n - 1)

    def _build(self, nums, node, left, right):
        if left == right:
            self.tree[node] = nums[left]
            return
        mid = (left + right) // 2
        self._build(nums, node * 2, left, mid)
        self._build(nums, node * 2 + 1, mid + 1, right)
        self.tree[node] = self.tree[node * 2] + self.tree[node * 2 + 1]

    def update(self, index, val, node=1, left=0, right=None):
        if right is None:
            right = self.n - 1
        if left == right:
            self.tree[node] = val
            return
        mid = (left + right) // 2
        if index <= mid:
            self.update(index, val, node * 2, left, mid)
        else:
            self.update(index, val, node * 2 + 1, mid + 1, right)
        self.tree[node] = self.tree[node * 2] + self.tree[node * 2 + 1]

    def query(self, ql, qr, node=1, left=0, right=None):
        if right is None:
            right = self.n - 1
        if ql > right or qr < left:
            return 0
        if ql <= left and right <= qr:
            return self.tree[node]
        mid = (left + right) // 2
        return (self.query(ql, qr, node * 2, left, mid) +
                self.query(ql, qr, node * 2 + 1, mid + 1, right))


# ---------------------------------------------------------------------------
# Common patterns
# ---------------------------------------------------------------------------

def max_depth(root):
    if not root:
        return 0
    return 1 + max(max_depth(root.left), max_depth(root.right))


def is_symmetric(root):
    def mirror(left, right):
        if not left and not right:
            return True
        if not left or not right:
            return False
        return (left.val == right.val and
                mirror(left.left, right.right) and
                mirror(left.right, right.left))
    return mirror(root.left, root.right) if root else True


def diameter_of_binary_tree(root):
    diameter = 0

    def height(node):
        nonlocal diameter
        if not node:
            return 0
        left = height(node.left)
        right = height(node.right)
        diameter = max(diameter, left + right)
        return 1 + max(left, right)

    height(root)
    return diameter


def lowest_common_ancestor(root, p, q):
    if not root or root == p or root == q:
        return root
    left = lowest_common_ancestor(root.left, p, q)
    right = lowest_common_ancestor(root.right, p, q)
    if left and right:
        return root
    return left if left else right


def build_tree(preorder, inorder):
    if not preorder:
        return None
    root_val = preorder[0]
    root = TreeNode(root_val)
    mid = inorder.index(root_val)
    root.left = build_tree(preorder[1:mid + 1], inorder[:mid])
    root.right = build_tree(preorder[mid + 1:], inorder[mid + 1:])
    return root


def kth_smallest(root, k):
    stack = []
    current = root
    while current or stack:
        while current:
            stack.append(current)
            current = current.left
        current = stack.pop()
        k -= 1
        if k == 0:
            return current.val
        current = current.right
    return -1


def serialize(root):
    def dfs(node):
        if not node:
            return ['null']
        return [str(node.val)] + dfs(node.left) + dfs(node.right)
    return ','.join(dfs(root))


def deserialize(data):
    values = iter(data.split(','))

    def dfs():
        val = next(values)
        if val == 'null':
            return None
        node = TreeNode(int(val))
        node.left = dfs()
        node.right = dfs()
        return node

    return dfs()


# ---------------------------------------------------------------------------
# Tests
# ---------------------------------------------------------------------------

def expect(actual, expected, name):
    ok = actual == expected
    print(f"  [{'PASS' if ok else 'FAIL'}] {name}: got {actual}, expected {expected}")
    return ok


def main():
    all_pass = True

    print("== traversals ==")
    # Tree:       1
    #            / \
    #           2   3
    #          / \   \
    #         4   5   6
    root = build_tree_from_list([1, 2, 3, 4, 5, None, 6])
    all_pass &= expect(preorder(root), [1, 2, 4, 5, 3, 6], "preorder")
    all_pass &= expect(inorder(root), [4, 2, 5, 1, 3, 6], "inorder")
    all_pass &= expect(postorder(root), [4, 5, 2, 6, 3, 1], "postorder")
    all_pass &= expect(preorder_iterative(root), [1, 2, 4, 5, 3, 6], "preorder iterative")
    all_pass &= expect(inorder_iterative(root), [4, 2, 5, 1, 3, 6], "inorder iterative")
    all_pass &= expect(level_order(root), [[1], [2, 3], [4, 5, 6]], "level order")

    print("== BST ==")
    bst = build_tree_from_list([8, 3, 10, 1, 6, None, 14, None, None, 4, 7, 13])
    all_pass &= expect(search_bst(bst, 6).val, 6, "search found")
    all_pass &= expect(search_bst(bst, 99), None, "search not found")
    all_pass &= expect(is_valid_bst(bst), True, "valid bst")
    all_pass &= expect(is_valid_bst(build_tree_from_list([5, 1, 4, None, None, 3, 6])), False, "invalid bst")
    bst2 = insert_bst(build_tree_from_list([2, 1]), 3)
    all_pass &= expect(preorder(bst2), [2, 1, 3], "insert bst")
    bst3 = build_tree_from_list([5, 3, 6, 2, 4, None, 7])
    bst3 = delete_node(bst3, 3)
    all_pass &= expect(inorder(bst3), [2, 4, 5, 6, 7], "delete with two children")
    bst3 = delete_node(bst3, 5)
    all_pass &= expect(inorder(bst3), [2, 4, 6, 7], "delete root")
    all_pass &= expect(kth_smallest(build_tree_from_list([3, 1, 4, None, 2]), 3), 3, "kth smallest")

    print("== AVL ==")
    avl = None
    for v in [10, 20, 30, 40, 50, 25]:
        avl = avl_insert(avl, v)
    all_pass &= expect(avl_inorder(avl), [10, 20, 25, 30, 40, 50], "avl inorder sorted")
    # Height of a balanced 6-node AVL should be ~3 (log n)
    all_pass &= expect(_height(avl), 3, "avl height ~ log n")

    print("== trie ==")
    trie = Trie()
    trie.insert("apple")
    all_pass &= expect(trie.search("apple"), True, "trie search apple")
    all_pass &= expect(trie.search("app"), False, "trie search app (prefix only)")
    all_pass &= expect(trie.starts_with("app"), True, "trie starts_with app")
    trie.insert("app")
    all_pass &= expect(trie.search("app"), True, "trie search app after insert")
    all_pass &= expect(trie.search("aple"), False, "trie search aple")

    print("== segment tree ==")
    seg = SegmentTree([1, 2, 3, 4, 5, 6, 7, 8])
    all_pass &= expect(seg.query(0, 7), 36, "seg sum all")
    all_pass &= expect(seg.query(2, 5), 18, "seg sum 2..5")
    seg.update(3, 10)
    all_pass &= expect(seg.query(0, 7), 42, "seg sum after update")
    all_pass &= expect(seg.query(3, 3), 10, "seg point query")

    print("== patterns ==")
    all_pass &= expect(max_depth(root), 3, "max depth")
    all_pass &= expect(is_symmetric(build_tree_from_list([1, 2, 2, 3, 4, 4, 3])), True, "symmetric true")
    all_pass &= expect(is_symmetric(build_tree_from_list([1, 2, 2, None, 3, None, 3])), False, "symmetric false")
    all_pass &= expect(diameter_of_binary_tree(build_tree_from_list([1, 2, 3, 4, 5])), 3, "diameter")
    lca_root = build_tree_from_list([3, 5, 1, 6, 2, 0, 8, None, None, 7, 4])
    p5 = lca_root.left
    p1 = lca_root.right
    p4 = lca_root.left.right.right
    all_pass &= expect(lowest_common_ancestor(lca_root, p5, p1).val, 3, "lca 5,1 -> 3")
    all_pass &= expect(lowest_common_ancestor(lca_root, p5, p4).val, 5, "lca 5,4 -> 5")
    rebuilt = build_tree(preorder=[3, 9, 20, 15, 7], inorder=[9, 3, 15, 20, 7])
    all_pass &= expect(preorder(rebuilt), [3, 9, 20, 15, 7], "build from pre+in")
    ser = serialize(root)
    all_pass &= expect(ser, "1,2,4,null,null,5,null,null,3,null,6,null,null", "serialize")
    all_pass &= expect(preorder(deserialize(ser)), [1, 2, 4, 5, 3, 6], "deserialize roundtrip")

    print()
    print("ALL TESTS PASSED" if all_pass else "SOME TESTS FAILED")
    return 0 if all_pass else 1


if __name__ == "__main__":
    raise SystemExit(main())
