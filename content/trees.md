# Trees — Complete Interview Guide

## Table of Contents
1. [What is a Tree?](#what-is-a-tree)
2. [Tree Terminology](#tree-terminology)
3. [Binary Trees](#binary-trees)
4. [Tree Traversals](#tree-traversals)
5. [Binary Search Trees (BST)](#binary-search-trees-bst)
6. [Balanced Trees (AVL, Red-Black)](#balanced-trees-avl-red-black)
7. [Tries](#tries)
8. [Segment Trees](#segment-trees)
9. [Common Patterns & Problems](#common-patterns--problems)
10. [Time & Space Complexity](#time--space-complexity)
11. [Quick Reference](#quick-reference)
12. [Implementations](#implementations)

---

## What is a Tree?

A **tree** is a hierarchical, non-linear data structure consisting of **nodes** connected by **edges**. It's a special case of a graph: **connected, acyclic, with N nodes and N-1 edges**, and exactly **one path** between any two nodes.

```mermaid
flowchart TD
    A(("A")) --> B(("B"))
    A --> C(("C"))
    B --> D(("D"))
    B --> E(("E"))
    C --> F(("F"))
```

**Why trees matter in interviews:**
- Trees give **O(log n)** search/insert/delete when balanced (BST, AVL, Red-Black)
- Hierarchical data: file systems, DOM, org charts, ASTs, routing tables
- Recursion is the natural fit — most tree problems are 10-20 lines of recursive code

### Tree vs Graph vs Linked List

| | Linked List | Tree | Graph |
|--|-------------|------|-------|
| **Structure** | Linear chain | Hierarchical | Arbitrary |
| **Cycles** | None | None | Allowed |
| **Root** | Head | One root | No root |
| **Parents** | One next | One parent (except root) | None |
| **Children** | One | Many | Many |
| **Edges** | N-1 | N-1 | Any |

---

## Tree Terminology

| Term | Definition | In the diagram below |
|------|-----------|---------------------|
| **Root** | The top node, no parent | A |
| **Node** | An element holding data | B, C, D, ... |
| **Edge** | Connection between nodes | The lines |
| **Parent** | Direct ancestor of a node | B is parent of D |
| **Child** | Direct descendant of a node | D, E are children of B |
| **Sibling** | Nodes with the same parent | D and E are siblings |
| **Leaf** | Node with no children | D, E, F |
| **Internal node** | Node with at least one child | A, B, C |
| **Subtree** | A node and all its descendants | B + D + E is a subtree |
| **Depth** | Edges from root to the node | Depth of D = 2 |
| **Height** | Edges from node to deepest leaf | Height of A = 2 |
| **Level** | Depth + 1 (root is level 1) | C is level 2 |
| **Degree** | Number of children | B has degree 2 |

```mermaid
flowchart TD
    A(("A<br/>root, height 2")) --> B(("B<br/>internal"))
    A --> C(("C<br/>internal"))
    B --> D(("D<br/>leaf"))
    B --> E(("E<br/>leaf"))
    C --> F(("F<br/>leaf"))
```

**Key formulas:**
- **Height of a tree** = height of root = max depth of any node
- **Max nodes at level L** = 2^(L-1)
- **Max nodes in a binary tree of height h** = 2^(h+1) − 1
- **Min height of a binary tree with N nodes** = ⌊log₂ N⌋

---

## Binary Trees

A **binary tree** is a tree where every node has **at most 2 children** (left and right).

```mermaid
flowchart TD
    A(("A")) --> B(("B"))
    A --> C(("C"))
    B --> D(("D"))
    B --> E(("E"))
    C --> F(("F"))
    C --> G(("G"))
```

### Node Structure

**Python**
```python
class TreeNode:
    def __init__(self, val=0, left=None, right=None):
        self.val = val
        self.left = left
        self.right = right
```

**C++**
```cpp
struct TreeNode {
    int val;
    TreeNode* left;
    TreeNode* right;
    TreeNode(int x) : val(x), left(nullptr), right(nullptr) {}
};
```

**TypeScript**
```typescript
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
```

### Full, Complete & Perfect Binary Trees

```mermaid
flowchart TD
    subgraph Full["Full: every node has 0 or 2 children"]
        direction TB
        A1(("A")) --> B1(("B"))
        A1 --> C1(("C"))
        B1 --> D1(("D"))
        B1 --> E1(("E"))
    end
    subgraph Complete["Complete: all levels filled except possibly last (left-filled)"]
        direction TB
        A2(("A")) --> B2(("B"))
        A2 --> C2(("C"))
        B2 --> D2(("D"))
        B2 --> E2(("E"))
        C2 --> F2(("F"))
    end
    subgraph Perfect["Perfect: all levels completely filled"]
        direction TB
        A3(("A")) --> B3(("B"))
        A3 --> C3(("C"))
        B3 --> D3(("D"))
        B3 --> E3(("E"))
        C3 --> F3(("F"))
        C3 --> G3(("G"))
    end
    Full ~~~ Complete
    Complete ~~~ Perfect
```

| Type | Definition | Node count (height h) |
|------|-----------|----------------------|
| **Full** | Every node has 0 or 2 children | ≤ 2^(h+1) − 1 |
| **Complete** | All levels filled except possibly last, filled left-to-right | 2^h to 2^(h+1) − 1 |
| **Perfect** | All levels completely filled | Exactly 2^(h+1) − 1 |
| **Balanced** | Height = O(log n) | Any |

---

## Tree Traversals

### Depth-First Search (DFS) — 3 orders

Given this tree, the three DFS orders visit nodes in different sequences:

```mermaid
flowchart TD
    A(("A")) --> B(("B"))
    A --> C(("C"))
    B --> D(("D"))
    B --> E(("E"))
    C --> F(("F"))
```

| Order | Sequence | Pattern |
|-------|----------|---------|
| **Preorder** | A → B → D → E → C → F | node, left, right |
| **Inorder** | D → B → E → A → F → C | left, node, right |
| **Postorder** | D → E → B → F → C → A | left, right, node |

**Mnemonics:** the name says *where the root goes* — pre(root first), in(root middle), post(root last).

**Python**
```python
def preorder(root):
    if not root: return []
    return [root.val] + preorder(root.left) + preorder(root.right)

def inorder(root):
    if not root: return []
    return inorder(root.left) + [root.val] + inorder(root.right)

def postorder(root):
    if not root: return []
    return postorder(root.left) + postorder(root.right) + [root.val]
```

**C++**
```cpp
#include <vector>

vector<int> preorder(TreeNode* root) {
    if (!root) return {};
    vector<int> res = {root->val};
    vector<int> l = preorder(root->left);
    vector<int> r = preorder(root->right);
    res.insert(res.end(), l.begin(), l.end());
    res.insert(res.end(), r.begin(), r.end());
    return res;
}

vector<int> inorder(TreeNode* root) {
    if (!root) return {};
    vector<int> res = inorder(root->left);
    res.push_back(root->val);
    vector<int> r = inorder(root->right);
    res.insert(res.end(), r.begin(), r.end());
    return res;
}

vector<int> postorder(TreeNode* root) {
    if (!root) return {};
    vector<int> res = postorder(root->left);
    vector<int> r = postorder(root->right);
    res.insert(res.end(), r.begin(), r.end());
    res.push_back(root->val);
    return res;
}
```

**TypeScript**
```typescript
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
```

### Iterative DFS (explicit stack)

**Python**
```python
def preorder_iterative(root):
    if not root: return []
    result, stack = [], [root]
    while stack:
        node = stack.pop()
        result.append(node.val)
        if node.right: stack.append(node.right)
        if node.left: stack.append(node.left)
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
```

**C++**
```cpp
#include <vector>
#include <stack>

vector<int> preorderIterative(TreeNode* root) {
    vector<int> result;
    if (!root) return result;
    stack<TreeNode*> stk;
    stk.push(root);
    while (!stk.empty()) {
        TreeNode* node = stk.top(); stk.pop();
        result.push_back(node->val);
        if (node->right) stk.push(node->right);
        if (node->left) stk.push(node->left);
    }
    return result;
}

vector<int> inorderIterative(TreeNode* root) {
    vector<int> result;
    stack<TreeNode*> stk;
    TreeNode* current = root;
    while (current || !stk.empty()) {
        while (current) {
            stk.push(current);
            current = current->left;
        }
        current = stk.top(); stk.pop();
        result.push_back(current->val);
        current = current->right;
    }
    return result;
}
```

**TypeScript**
```typescript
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
```

### Breadth-First Search (Level Order)

Visits nodes level by level, using a **queue**.

```mermaid
flowchart TD
    A(("A<br/>level 1")) --> B(("B<br/>level 2"))
    A --> C(("C<br/>level 2"))
    B --> D(("D<br/>level 3"))
    B --> E(("E<br/>level 3"))
    C --> F(("F<br/>level 3"))
```

**Level order**: A | B C | D E F

**Python**
```python
from collections import deque

def level_order(root):
    if not root: return []
    result, queue = [], deque([root])
    while queue:
        level = []
        for _ in range(len(queue)):
            node = queue.popleft()
            level.append(node.val)
            if node.left: queue.append(node.left)
            if node.right: queue.append(node.right)
        result.append(level)
    return result
```

**C++**
```cpp
#include <vector>
#include <queue>

vector<vector<int>> levelOrder(TreeNode* root) {
    vector<vector<int>> result;
    if (!root) return result;
    queue<TreeNode*> q;
    q.push(root);
    while (!q.empty()) {
        int size = q.size();
        vector<int> level;
        for (int i = 0; i < size; i++) {
            TreeNode* node = q.front(); q.pop();
            level.push_back(node->val);
            if (node->left) q.push(node->left);
            if (node->right) q.push(node->right);
        }
        result.push_back(level);
    }
    return result;
}
```

**TypeScript**
```typescript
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
```

### Traversal Comparison

| Traversal | Order | Structure | Use case |
|-----------|-------|-----------|----------|
| Preorder | root → left → right | Stack/recursion | Copy tree, serialize, prefix notation |
| Inorder | left → root → right | Stack/recursion | **BST → sorted order** |
| Postorder | left → right → root | Stack/recursion | Delete tree, postfix, bottom-up DP |
| Level order | top → bottom, left → right | Queue | Shortest path (unweighted), zigzag |

---

## Binary Search Trees (BST)

A **BST** is a binary tree where for every node:
- **Left subtree** contains only values **< node**
- **Right subtree** contains only values **> node**
- Both subtrees are BSTs

```mermaid
flowchart TD
    A(("8")) --> B(("3"))
    A --> C(("10"))
    B --> D(("1"))
    B --> E(("6"))
    E --> F(("4"))
    E --> G(("7"))
    C --> H(("14"))
    H --> I(("13"))
```

### Why BSTs are powerful
- **Search / insert / delete: O(log n)** average (balanced), O(n) worst (skewed)
- **Inorder traversal gives sorted order** — a fundamental interview fact

### Search

**Python**
```python
def search_bst(root, target):
    if not root or root.val == target:
        return root
    if target < root.val:
        return search_bst(root.left, target)
    return search_bst(root.right, target)
```

**C++**
```cpp
TreeNode* searchBST(TreeNode* root, int target) {
    if (!root || root->val == target) return root;
    if (target < root->val) return searchBST(root->left, target);
    return searchBST(root->right, target);
}
```

**TypeScript**
```typescript
function searchBST(root: TreeNode | null, target: number): TreeNode | null {
    if (!root || root.val === target) return root;
    if (target < root.val) return searchBST(root.left, target);
    return searchBST(root.right, target);
}
```

### Insert

**Python**
```python
def insert_bst(root, val):
    if not root:
        return TreeNode(val)
    if val < root.val:
        root.left = insert_bst(root.left, val)
    else:
        root.right = insert_bst(root.right, val)
    return root
```

**C++**
```cpp
TreeNode* insertBST(TreeNode* root, int val) {
    if (!root) return new TreeNode(val);
    if (val < root->val) root->left = insertBST(root->left, val);
    else root->right = insertBST(root->right, val);
    return root;
}
```

**TypeScript**
```typescript
function insertBST(root: TreeNode | null, val: number): TreeNode {
    if (!root) return new TreeNode(val);
    if (val < root.val) root.left = insertBST(root.left, val);
    else root.right = insertBST(root.right, val);
    return root;
}
```

### Delete (the trickiest BST op)

Three cases:
1. **Leaf** → just remove it
2. **One child** → replace node with its child
3. **Two children** → replace with **inorder successor** (smallest in right subtree), then delete that successor

**Python**
```python
def delete_node(root, key):
    if not root:
        return None
    if key < root.val:
        root.left = delete_node(root.left, key)
    elif key > root.val:
        root.right = delete_node(root.right, key)
    else:
        # Case 1 & 2: leaf or one child
        if not root.left:
            return root.right
        if not root.right:
            return root.left
        # Case 3: two children → find inorder successor
        successor = root.right
        while successor.left:
            successor = successor.left
        root.val = successor.val
        root.right = delete_node(root.right, successor.val)
    return root
```

**C++**
```cpp
TreeNode* deleteNode(TreeNode* root, int key) {
    if (!root) return nullptr;
    if (key < root->val) {
        root->left = deleteNode(root->left, key);
    } else if (key > root->val) {
        root->right = deleteNode(root->right, key);
    } else {
        if (!root->left) return root->right;
        if (!root->right) return root->left;
        TreeNode* successor = root->right;
        while (successor->left) successor = successor->left;
        root->val = successor->val;
        root->right = deleteNode(root->right, successor->val);
    }
    return root;
}
```

**TypeScript**
```typescript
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
```

### Validate BST

**Python**
```python
def is_valid_bst(root, low=float('-inf'), high=float('inf')):
    if not root:
        return True
    if not (low < root.val < high):
        return False
    return (is_valid_bst(root.left, low, root.val) and
            is_valid_bst(root.right, root.val, high))
```

**C++**
```cpp
#include <climits>

bool isValidBST(TreeNode* root, long long low = LLONG_MIN, long long high = LLONG_MAX) {
    if (!root) return true;
    if (root->val <= low || root->val >= high) return false;
    return isValidBST(root->left, low, root->val) &&
           isValidBST(root->right, root->val, high);
}
```

**TypeScript**
```typescript
function isValidBST(root: TreeNode | null, low = -Infinity, high = Infinity): boolean {
    if (!root) return true;
    if (root.val <= low || root.val >= high) return false;
    return isValidBST(root.left, low, root.val) &&
           isValidBST(root.right, root.val, high);
}
```

---

## Balanced Trees (AVL, Red-Black)

### Why balance matters
A BST becomes a **linked list** if you insert sorted data (1, 2, 3, ...) — O(n) operations. Balanced trees keep height O(log n) by **rotating** after insert/delete.

```
Skewed (bad):                  Balanced (good):
    1                            4
     \                          / \
      2                        2   6
       \                      / \ / \
        3                    1  3 5  7
         \
          4
  height = n (O(n) ops)     height = log n (O(log n) ops)
```

### AVL Tree
- Every node stores a **balance factor** = height(left) − height(right) ∈ {−1, 0, 1}
- After insert/delete, if a node's balance is ±2, **rotate** to fix
- **Strictest balancing** → guaranteed O(log n), but more rotations (slower writes)

### Red-Black Tree
- Nodes colored red/black with 5 invariants (root black, no red-red, equal black-height paths, ...)
- **Looser balancing** (max height ≈ 2·log n) → fewer rotations, faster writes
- Used by: **std::map, std::set, TreeMap, Linux scheduler**

### Rotations (the core balancing move)

```
Right rotate (LL case):          Left rotate (RR case):

      y                           x
     / \                         / \
    x   C                       A   y
   / \                             / \
  A   B                           B   C

  becomes:                      becomes:
      x                           y
     / \                         / \
    A   y                       x   C
       / \                     / \
      B   C                   A   B
```

**4 cases** (after insert): LL → right rotate, RR → left rotate, LR → left-right, RL → right-left.

**Python (AVL insert)**
```python
class AVLNode:
    def __init__(self, val):
        self.val = val
        self.left = None
        self.right = None
        self.height = 1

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

    # LL
    if bal > 1 and val < root.left.val:
        return _rotate_right(root)
    # RR
    if bal < -1 and val > root.right.val:
        return _rotate_left(root)
    # LR
    if bal > 1 and val > root.left.val:
        root.left = _rotate_left(root.left)
        return _rotate_right(root)
    # RL
    if bal < -1 and val < root.right.val:
        root.right = _rotate_right(root.right)
        return _rotate_left(root)
    return root
```

**C++**
```cpp
#include <algorithm>

struct AVLNode {
    int val, height;
    AVLNode* left;
    AVLNode* right;
    AVLNode(int x) : val(x), height(1), left(nullptr), right(nullptr) {}
};

int height(AVLNode* n) { return n ? n->height : 0; }
int balance(AVLNode* n) { return n ? height(n->left) - height(n->right) : 0; }

AVLNode* rotateRight(AVLNode* y) {
    AVLNode* x = y->left;
    AVLNode* t2 = x->right;
    x->right = y;
    y->left = t2;
    y->height = 1 + std::max(height(y->left), height(y->right));
    x->height = 1 + std::max(height(x->left), height(x->right));
    return x;
}

AVLNode* rotateLeft(AVLNode* x) {
    AVLNode* y = x->right;
    AVLNode* t2 = y->left;
    y->left = x;
    x->right = t2;
    x->height = 1 + std::max(height(x->left), height(x->right));
    y->height = 1 + std::max(height(y->left), height(y->right));
    return y;
}

AVLNode* avlInsert(AVLNode* root, int val) {
    if (!root) return new AVLNode(val);
    if (val < root->val) root->left = avlInsert(root->left, val);
    else if (val > root->val) root->right = avlInsert(root->right, val);
    else return root;

    root->height = 1 + std::max(height(root->left), height(root->right));
    int bal = balance(root);

    if (bal > 1 && val < root->left->val) return rotateRight(root);
    if (bal < -1 && val > root->right->val) return rotateLeft(root);
    if (bal > 1 && val > root->left->val) {
        root->left = rotateLeft(root->left);
        return rotateRight(root);
    }
    if (bal < -1 && val < root->right->val) {
        root->right = rotateRight(root->right);
        return rotateLeft(root);
    }
    return root;
}
```

**TypeScript**
```typescript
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
```

### AVL vs Red-Black

| Aspect | AVL | Red-Black |
|--------|-----|-----------|
| **Balancing** | Strict (height diff ≤ 1) | Loose (height ≤ 2·log n) |
| **Lookup** | Faster (shorter height) | Slightly slower |
| **Insert/Delete** | More rotations | Fewer rotations |
| **Best for** | Read-heavy workloads | Write-heavy workloads |
| **Used in** | Databases, in-memory indexes | std::map, TreeMap, schedulers |

---

## Tries

A **trie** (prefix tree) stores strings character-by-character so prefixes are shared.

```mermaid
flowchart TD
    R(("root")) --> A1(("a"))
    R --> B1(("b"))
    A1 --> A2(("p"))
    A2 --> A3(("p"))
    A3 --> A4(("l"))
    A4 --> A5(("e"))
    A5 --> E1(("★ end"))
    B1 --> B2(("a"))
    B2 --> B3(("t"))
    B3 --> E2(("★ end"))
```

Stores: "apple", "bat". The `★` marks a complete word.

### Trie Operations

**Python**
```python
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
```

**C++**
```cpp
#include <string>
#include <unordered_map>

class TrieNode {
public:
    unordered_map<char, TrieNode*> children;
    bool isEnd = false;
};

class Trie {
public:
    Trie() { root = new TrieNode(); }

    void insert(const string& word) {
        TrieNode* node = root;
        for (char ch : word) {
            if (!node->children.count(ch)) node->children[ch] = new TrieNode();
            node = node->children[ch];
        }
        node->isEnd = true;
    }

    bool search(const string& word) {
        TrieNode* node = root;
        for (char ch : word) {
            if (!node->children.count(ch)) return false;
            node = node->children[ch];
        }
        return node->isEnd;
    }

    bool startsWith(const string& prefix) {
        TrieNode* node = root;
        for (char ch : prefix) {
            if (!node->children.count(ch)) return false;
            node = node->children[ch];
        }
        return true;
    }

private:
    TrieNode* root;
};
```

**TypeScript**
```typescript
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
```

### Trie vs Hash Map

| Aspect | Trie | Hash Map |
|--------|------|----------|
| Prefix queries (`startsWith`) | O(L) — natural | ❌ Not supported |
| Space | Shares prefixes | Full string per key |
| Sorted iteration | Yes (DFS) | No |
| Lookup | O(L) | O(1) avg (but O(L) to hash) |
| Use case | Autocomplete, spell check, IP routing | General key-value |

---

## Segment Trees

A **segment tree** answers **range queries** (sum, min, max, gcd) and supports **point updates**, both in **O(log n)**.

```mermaid
flowchart TD
    R(("sum 1..8 = 36")) --> L1(("1..4 = 10"))
    R --> R1(("5..8 = 26"))
    L1 --> L2(("1..2 = 3"))
    L1 --> L3(("3..4 = 7"))
    R1 --> L4(("5..6 = 11"))
    R1 --> L5(("7..8 = 15"))
    L2 --> A1(("1"))
    L2 --> A2(("2"))
    L3 --> A3(("3"))
    L3 --> A4(("4"))
    L4 --> A5(("5"))
    L4 --> A6(("6"))
    L5 --> A7(("7"))
    L5 --> A8(("8"))
```

**Array**: [1, 2, 3, 4, 5, 6, 7, 8]. Each internal node stores the sum of its range.

### Why not just a prefix sum?
Prefix sums answer range queries in O(1), **but** a point update costs O(n). Segment trees make **both** O(log n).

| Operation | Prefix sum | Segment tree |
|-----------|-----------|--------------|
| Range sum | O(1) | O(log n) |
| Point update | O(n) | O(log n) |

**Python (sum segment tree)**
```python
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
        if right is None: right = self.n - 1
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
        if right is None: right = self.n - 1
        if ql > right or qr < left:
            return 0
        if ql <= left and right <= qr:
            return self.tree[node]
        mid = (left + right) // 2
        return (self.query(ql, qr, node * 2, left, mid) +
                self.query(ql, qr, node * 2 + 1, mid + 1, right))
```

**C++**
```cpp
#include <vector>

class SegmentTree {
public:
    SegmentTree(const vector<int>& nums) : n(nums.size()), tree(4 * nums.size(), 0) {
        build(nums, 1, 0, n - 1);
    }

    void update(int index, int val) { update(index, val, 1, 0, n - 1); }

    int query(int ql, int qr) { return query(ql, qr, 1, 0, n - 1); }

private:
    int n;
    vector<int> tree;

    void build(const vector<int>& nums, int node, int left, int right) {
        if (left == right) {
            tree[node] = nums[left];
            return;
        }
        int mid = (left + right) / 2;
        build(nums, node * 2, left, mid);
        build(nums, node * 2 + 1, mid + 1, right);
        tree[node] = tree[node * 2] + tree[node * 2 + 1];
    }

    void update(int index, int val, int node, int left, int right) {
        if (left == right) {
            tree[node] = val;
            return;
        }
        int mid = (left + right) / 2;
        if (index <= mid) update(index, val, node * 2, left, mid);
        else update(index, val, node * 2 + 1, mid + 1, right);
        tree[node] = tree[node * 2] + tree[node * 2 + 1];
    }

    int query(int ql, int qr, int node, int left, int right) {
        if (ql > right || qr < left) return 0;
        if (ql <= left && right <= qr) return tree[node];
        int mid = (left + right) / 2;
        return query(ql, qr, node * 2, left, mid) +
               query(ql, qr, node * 2 + 1, mid + 1, right);
    }
};
```

**TypeScript**
```typescript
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
```

---

## Common Patterns & Problems

### Pattern 1: Max Depth (Height)

**Python**
```python
def max_depth(root):
    if not root:
        return 0
    return 1 + max(max_depth(root.left), max_depth(root.right))
```

**C++**
```cpp
int maxDepth(TreeNode* root) {
    if (!root) return 0;
    return 1 + std::max(maxDepth(root->left), maxDepth(root->right));
}
```

**TypeScript**
```typescript
function maxDepth(root: TreeNode | null): number {
    if (!root) return 0;
    return 1 + Math.max(maxDepth(root.left), maxDepth(root.right));
}
```

### Pattern 2: Symmetric Tree (Mirror Check)

**Python**
```python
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
```

**C++**
```cpp
bool isMirror(TreeNode* left, TreeNode* right) {
    if (!left && !right) return true;
    if (!left || !right) return false;
    return left->val == right->val &&
           isMirror(left->left, right->right) &&
           isMirror(left->right, right->left);
}

bool isSymmetric(TreeNode* root) {
    return root ? isMirror(root->left, root->right) : true;
}
```

**TypeScript**
```typescript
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
```

### Pattern 3: Diameter of a Tree

The diameter is the longest path between any two nodes. It may **not** pass through the root.

**Python**
```python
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
```

**C++**
```cpp
int diameter = 0;

int height(TreeNode* node) {
    if (!node) return 0;
    int left = height(node->left);
    int right = height(node->right);
    diameter = std::max(diameter, left + right);
    return 1 + std::max(left, right);
}

int diameterOfBinaryTree(TreeNode* root) {
    diameter = 0;
    height(root);
    return diameter;
}
```

**TypeScript**
```typescript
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
```

### Pattern 4: Lowest Common Ancestor (LCA)

```mermaid
flowchart TD
    A(("3")) --> B(("5"))
    A --> C(("1"))
    B --> D(("6"))
    B --> E(("2"))
    C --> F(("0"))
    C --> G(("8"))
    E --> H(("7"))
    E --> I(("4"))
```

LCA of 5 and 1 = 3. LCA of 5 and 4 = 5.

**Python**
```python
def lowest_common_ancestor(root, p, q):
    if not root or root == p or root == q:
        return root
    left = lowest_common_ancestor(root.left, p, q)
    right = lowest_common_ancestor(root.right, p, q)
    if left and right:
        return root
    return left if left else right
```

**C++**
```cpp
TreeNode* lowestCommonAncestor(TreeNode* root, TreeNode* p, TreeNode* q) {
    if (!root || root == p || root == q) return root;
    TreeNode* left = lowestCommonAncestor(root->left, p, q);
    TreeNode* right = lowestCommonAncestor(root->right, p, q);
    if (left && right) return root;
    return left ? left : right;
}
```

**TypeScript**
```typescript
function lowestCommonAncestor(root: TreeNode | null, p: TreeNode, q: TreeNode): TreeNode | null {
    if (!root || root === p || root === q) return root;
    const left = lowestCommonAncestor(root.left, p, q);
    const right = lowestCommonAncestor(root.right, p, q);
    if (left && right) return root;
    return left ?? right;
}
```

### Pattern 5: Build Tree from Preorder + Inorder

**Python**
```python
def build_tree(preorder, inorder):
    if not preorder:
        return None
    root_val = preorder[0]
    root = TreeNode(root_val)
    mid = inorder.index(root_val)
    root.left = build_tree(preorder[1:mid + 1], inorder[:mid])
    root.right = build_tree(preorder[mid + 1:], inorder[mid + 1:])
    return root
```

**C++**
```cpp
#include <vector>
#include <unordered_map>

TreeNode* build(const vector<int>& preorder, const vector<int>& inorder,
                int& preIdx, int inLeft, int inRight,
                const unordered_map<int, int>& inMap) {
    if (inLeft > inRight) return nullptr;
    int rootVal = preorder[preIdx++];
    TreeNode* root = new TreeNode(rootVal);
    int mid = inMap.at(rootVal);
    root->left = build(preorder, inorder, preIdx, inLeft, mid - 1, inMap);
    root->right = build(preorder, inorder, preIdx, mid + 1, inRight, inMap);
    return root;
}

TreeNode* buildTree(const vector<int>& preorder, const vector<int>& inorder) {
    unordered_map<int, int> inMap;
    for (int i = 0; i < inorder.size(); i++) inMap[inorder[i]] = i;
    int preIdx = 0;
    return build(preorder, inorder, preIdx, 0, inorder.size() - 1, inMap);
}
```

**TypeScript**
```typescript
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
```

### Pattern 6: Kth Smallest in a BST

**Python**
```python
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
```

**C++**
```cpp
#include <stack>

int kthSmallest(TreeNode* root, int k) {
    stack<TreeNode*> stk;
    TreeNode* current = root;
    while (current || !stk.empty()) {
        while (current) {
            stk.push(current);
            current = current->left;
        }
        current = stk.top(); stk.pop();
        if (--k == 0) return current->val;
        current = current->right;
    }
    return -1;
}
```

**TypeScript**
```typescript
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
```

### Pattern 7: Serialize & Deserialize

**Python**
```python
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
```

**C++**
```cpp
#include <string>
#include <sstream>

void serializeHelper(TreeNode* root, stringstream& ss) {
    if (!root) { ss << "null "; return; }
    ss << root->val << ' ';
    serializeHelper(root->left, ss);
    serializeHelper(root->right, ss);
}

string serialize(TreeNode* root) {
    stringstream ss;
    serializeHelper(root, ss);
    return ss.str();
}

TreeNode* deserializeHelper(istringstream& iss) {
    string token;
    iss >> token;
    if (token == "null") return nullptr;
    TreeNode* node = new TreeNode(stoi(token));
    node->left = deserializeHelper(iss);
    node->right = deserializeHelper(iss);
    return node;
}

TreeNode* deserialize(const string& data) {
    istringstream iss(data);
    return deserializeHelper(iss);
}
```

**TypeScript**
```typescript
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
```

---

## Time & Space Complexity

| Operation | BST (balanced) | AVL | Red-Black | Trie |
|-----------|---------------|-----|-----------|------|
| Search | O(log n) | O(log n) | O(log n) | O(L) |
| Insert | O(log n) | O(log n) | O(log n) | O(L) |
| Delete | O(log n) | O(log n) | O(log n) | O(L) |
| Traversal | O(n) | O(n) | O(n) | O(n·L) |

| Traversal | Time | Space (recursive) | Space (iterative) |
|-----------|------|-------------------|-------------------|
| Preorder | O(n) | O(h) | O(h) |
| Inorder | O(n) | O(h) | O(h) |
| Postorder | O(n) | O(h) | O(h) |
| Level order | O(n) | O(n) | O(w) — max width |

| Pattern | Time | Space |
|---------|------|-------|
| Max depth | O(n) | O(h) |
| Symmetric | O(n) | O(h) |
| Diameter | O(n) | O(h) |
| LCA | O(n) | O(h) |
| Build from pre+inorder | O(n) | O(n) |
| Kth smallest (BST) | O(h + k) | O(h) |
| Segment tree build | O(n) | O(n) |
| Segment tree query/update | O(log n) | O(log n) |

*(h = tree height; O(log n) for balanced, O(n) for skewed)*

---

## Quick Reference

### When to use what technique?
- **Recursion**: most tree problems — depth, symmetry, LCA, diameter
- **Inorder traversal**: BST → sorted sequence, kth smallest
- **Level order (BFS)**: zigzag, right-side view, min depth
- **Two-pointer on trees**: path sum problems (root-to-leaf)
- **Prefix sum + hash map**: path sums along a root-to-leaf path
- **Trie**: prefix queries, autocomplete, word search
- **Segment tree**: range queries + point updates (sum/min/max/gcd)

### Common Mistakes
1. **Forgetting the null check** — every recursive call must handle `null` first
2. **Not returning the new root** after insert/delete — the parent's child pointer must be updated
3. **BST validation using only `left.val < root.val`** — must check against a range (low/high bounds)
4. **Confusing depth and height** — depth is from root, height is to leaf
5. **Level order without snapshotting `len(queue)`** — the queue grows as you enqueue children
6. **Building LCA without both-subtree check** — must verify `left AND right` before returning root

### Problems by Difficulty

**Easy**: Max Depth, Invert Binary Tree, Same Tree, Symmetric Tree, Path Sum, Binary Tree Inorder Traversal

**Medium**: Validate BST, Kth Smallest in BST, Lowest Common Ancestor, Diameter, Level Order Traversal, Binary Tree Right Side View, Construct Binary Tree from Preorder/Inorder, Serialize & Deserialize

**Hard**: Binary Tree Maximum Path Sum, Recover BST, Serialize/Deserialize (iterative), Count Complete Tree Nodes, Word Search II (trie)

---

## Implementations

Full implementations available in:
- **Python**: `trees/trees.py`
- **C++**: `trees/trees.cpp`
- **TypeScript**: `trees/trees.ts`

### Running Python
```bash
python3 trees/trees.py
```

### Running C++
```bash
g++ -std=c++17 -o trees trees/trees.cpp
./trees
```
Note: The C++ file includes all necessary headers (`<iostream>`, `<vector>`, `<string>`, `<sstream>`, `<stack>`, `<queue>`, `<unordered_map>`, `<algorithm>`, `<climits>`).

### Running TypeScript
```bash
npx ts-node trees/trees.ts
# Or compile first:
tsc trees/trees.ts
node trees/trees.js
```

---

*Last Updated: August 2026*
