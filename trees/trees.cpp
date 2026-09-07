// Trees — complete interview implementation (C++17).
//
// Compile:  g++ -std=c++17 -o trees trees/trees.cpp
// Run:      ./trees

#include <iostream>
#include <vector>
#include <string>
#include <sstream>
#include <stack>
#include <queue>
#include <unordered_map>
#include <algorithm>
#include <climits>

using namespace std;

struct TreeNode {
    int val;
    TreeNode* left;
    TreeNode* right;
    TreeNode(int x) : val(x), left(nullptr), right(nullptr) {}
};

struct AVLNode {
    int val, height;
    AVLNode* left;
    AVLNode* right;
    AVLNode(int x) : val(x), height(1), left(nullptr), right(nullptr) {}
};

// ---------------------------------------------------------------------------
// Traversals
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// BST operations
// ---------------------------------------------------------------------------

TreeNode* searchBST(TreeNode* root, int target) {
    if (!root || root->val == target) return root;
    if (target < root->val) return searchBST(root->left, target);
    return searchBST(root->right, target);
}

TreeNode* insertBST(TreeNode* root, int val) {
    if (!root) return new TreeNode(val);
    if (val < root->val) root->left = insertBST(root->left, val);
    else root->right = insertBST(root->right, val);
    return root;
}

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

bool isValidBST(TreeNode* root, long long low = LLONG_MIN, long long high = LLONG_MAX) {
    if (!root) return true;
    if (root->val <= low || root->val >= high) return false;
    return isValidBST(root->left, low, root->val) &&
           isValidBST(root->right, root->val, high);
}

// ---------------------------------------------------------------------------
// AVL tree
// ---------------------------------------------------------------------------

int height(AVLNode* n) { return n ? n->height : 0; }
int balance(AVLNode* n) { return n ? height(n->left) - height(n->right) : 0; }

AVLNode* rotateRight(AVLNode* y) {
    AVLNode* x = y->left;
    AVLNode* t2 = x->right;
    x->right = y;
    y->left = t2;
    y->height = 1 + max(height(y->left), height(y->right));
    x->height = 1 + max(height(x->left), height(x->right));
    return x;
}

AVLNode* rotateLeft(AVLNode* x) {
    AVLNode* y = x->right;
    AVLNode* t2 = y->left;
    y->left = x;
    x->right = t2;
    x->height = 1 + max(height(x->left), height(x->right));
    y->height = 1 + max(height(y->left), height(y->right));
    return y;
}

AVLNode* avlInsert(AVLNode* root, int val) {
    if (!root) return new AVLNode(val);
    if (val < root->val) root->left = avlInsert(root->left, val);
    else if (val > root->val) root->right = avlInsert(root->right, val);
    else return root;

    root->height = 1 + max(height(root->left), height(root->right));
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

vector<int> avlInorder(AVLNode* root) {
    if (!root) return {};
    vector<int> res = avlInorder(root->left);
    res.push_back(root->val);
    vector<int> r = avlInorder(root->right);
    res.insert(res.end(), r.begin(), r.end());
    return res;
}

// ---------------------------------------------------------------------------
// Trie
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// Segment tree
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// Common patterns
// ---------------------------------------------------------------------------

int maxDepth(TreeNode* root) {
    if (!root) return 0;
    return 1 + max(maxDepth(root->left), maxDepth(root->right));
}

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

int diameter = 0;

int diameterHeight(TreeNode* node) {
    if (!node) return 0;
    int left = diameterHeight(node->left);
    int right = diameterHeight(node->right);
    diameter = max(diameter, left + right);
    return 1 + max(left, right);
}

int diameterOfBinaryTree(TreeNode* root) {
    diameter = 0;
    diameterHeight(root);
    return diameter;
}

TreeNode* lowestCommonAncestor(TreeNode* root, TreeNode* p, TreeNode* q) {
    if (!root || root == p || root == q) return root;
    TreeNode* left = lowestCommonAncestor(root->left, p, q);
    TreeNode* right = lowestCommonAncestor(root->right, p, q);
    if (left && right) return root;
    return left ? left : right;
}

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

// ---------------------------------------------------------------------------
// Build helper (level-order list, -1 = missing child)
// ---------------------------------------------------------------------------

TreeNode* buildTreeFromList(const vector<int>& values) {
    if (values.empty()) return nullptr;
    TreeNode* root = new TreeNode(values[0]);
    queue<TreeNode*> q;
    q.push(root);
    int i = 1;
    while (!q.empty() && i < values.size()) {
        TreeNode* node = q.front(); q.pop();
        if (i < values.size() && values[i] != -1) {
            node->left = new TreeNode(values[i]);
            q.push(node->left);
        }
        i++;
        if (i < values.size() && values[i] != -1) {
            node->right = new TreeNode(values[i]);
            q.push(node->right);
        }
        i++;
    }
    return root;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

bool expect(vector<int> actual, vector<int> expected, const string& name) {
    bool ok = actual == expected;
    cout << "  [" << (ok ? "PASS" : "FAIL") << "] " << name;
    if (!ok) {
        cout << ": got {";
        for (int v : actual) cout << v << ",";
        cout << "} expected {";
        for (int v : expected) cout << v << ",";
        cout << "}";
    }
    cout << "\n";
    return ok;
}

bool expectInt(int actual, int expected, const string& name) {
    bool ok = actual == expected;
    cout << "  [" << (ok ? "PASS" : "FAIL") << "] " << name
         << ": got " << actual << ", expected " << expected << "\n";
    return ok;
}

bool expectBool(bool actual, bool expected, const string& name) {
    bool ok = actual == expected;
    cout << "  [" << (ok ? "PASS" : "FAIL") << "] " << name
         << ": got " << (actual ? "true" : "false")
         << ", expected " << (expected ? "true" : "false") << "\n";
    return ok;
}

bool expectVecVec(vector<vector<int>> actual, vector<vector<int>> expected, const string& name) {
    bool ok = actual == expected;
    cout << "  [" << (ok ? "PASS" : "FAIL") << "] " << name << "\n";
    return ok;
}

int main() {
    bool allPass = true;

    cout << "== traversals ==\n";
    // Tree:       1
    //            / \
    //           2   3
    //          / \   \
    //         4   5   6
    TreeNode* root = buildTreeFromList({1, 2, 3, 4, 5, -1, 6});
    allPass &= expect(preorder(root), {1, 2, 4, 5, 3, 6}, "preorder");
    allPass &= expect(inorder(root), {4, 2, 5, 1, 3, 6}, "inorder");
    allPass &= expect(postorder(root), {4, 5, 2, 6, 3, 1}, "postorder");
    allPass &= expect(preorderIterative(root), {1, 2, 4, 5, 3, 6}, "preorder iterative");
    allPass &= expect(inorderIterative(root), {4, 2, 5, 1, 3, 6}, "inorder iterative");
    allPass &= expectVecVec(levelOrder(root), {{1}, {2, 3}, {4, 5, 6}}, "level order");

    cout << "== BST ==\n";
    TreeNode* bst = buildTreeFromList({8, 3, 10, 1, 6, -1, 14, -1, -1, 4, 7, 13});
    allPass &= expectInt(searchBST(bst, 6)->val, 6, "search found");
    allPass &= expectBool(searchBST(bst, 99) == nullptr, true, "search not found");
    allPass &= expectBool(isValidBST(bst), true, "valid bst");
    allPass &= expectBool(isValidBST(buildTreeFromList({5, 1, 4, -1, -1, 3, 6})), false, "invalid bst");
    TreeNode* bst2 = insertBST(buildTreeFromList({2, 1}), 3);
    allPass &= expect(preorder(bst2), {2, 1, 3}, "insert bst");
    TreeNode* bst3 = buildTreeFromList({5, 3, 6, 2, 4, -1, 7});
    bst3 = deleteNode(bst3, 3);
    allPass &= expect(inorder(bst3), {2, 4, 5, 6, 7}, "delete with two children");
    bst3 = deleteNode(bst3, 5);
    allPass &= expect(inorder(bst3), {2, 4, 6, 7}, "delete root");
    allPass &= expectInt(kthSmallest(buildTreeFromList({3, 1, 4, -1, 2}), 3), 3, "kth smallest");

    cout << "== AVL ==\n";
    AVLNode* avl = nullptr;
    for (int v : {10, 20, 30, 40, 50, 25}) avl = avlInsert(avl, v);
    allPass &= expect(avlInorder(avl), {10, 20, 25, 30, 40, 50}, "avl inorder sorted");
    allPass &= expectInt(height(avl), 3, "avl height ~ log n");

    cout << "== trie ==\n";
    Trie trie;
    trie.insert("apple");
    allPass &= expectBool(trie.search("apple"), true, "trie search apple");
    allPass &= expectBool(trie.search("app"), false, "trie search app (prefix only)");
    allPass &= expectBool(trie.startsWith("app"), true, "trie starts_with app");
    trie.insert("app");
    allPass &= expectBool(trie.search("app"), true, "trie search app after insert");
    allPass &= expectBool(trie.search("aple"), false, "trie search aple");

    cout << "== segment tree ==\n";
    SegmentTree seg({1, 2, 3, 4, 5, 6, 7, 8});
    allPass &= expectInt(seg.query(0, 7), 36, "seg sum all");
    allPass &= expectInt(seg.query(2, 5), 18, "seg sum 2..5");
    seg.update(3, 10);
    allPass &= expectInt(seg.query(0, 7), 42, "seg sum after update");
    allPass &= expectInt(seg.query(3, 3), 10, "seg point query");

    cout << "== patterns ==\n";
    allPass &= expectInt(maxDepth(root), 3, "max depth");
    allPass &= expectBool(isSymmetric(buildTreeFromList({1, 2, 2, 3, 4, 4, 3})), true, "symmetric true");
    allPass &= expectBool(isSymmetric(buildTreeFromList({1, 2, 2, -1, 3, -1, 3})), false, "symmetric false");
    allPass &= expectInt(diameterOfBinaryTree(buildTreeFromList({1, 2, 3, 4, 5})), 3, "diameter");
    TreeNode* lcaRoot = buildTreeFromList({3, 5, 1, 6, 2, 0, 8, -1, -1, 7, 4});
    allPass &= expectInt(lowestCommonAncestor(lcaRoot, lcaRoot->left, lcaRoot->right)->val, 3, "lca 5,1 -> 3");
    allPass &= expectInt(lowestCommonAncestor(lcaRoot, lcaRoot->left, lcaRoot->left->right->right)->val, 5, "lca 5,4 -> 5");
    TreeNode* rebuilt = buildTree({3, 9, 20, 15, 7}, {9, 3, 15, 20, 7});
    allPass &= expect(preorder(rebuilt), {3, 9, 20, 15, 7}, "build from pre+in");
    string ser = serialize(root);
    allPass &= expectBool(ser == "1 2 4 null null 5 null null 3 null 6 null null ", true, "serialize");
    allPass &= expect(preorder(deserialize(ser)), {1, 2, 4, 5, 3, 6}, "deserialize roundtrip");

    cout << "\n" << (allPass ? "ALL TESTS PASSED" : "SOME TESTS FAILED") << "\n";
    return allPass ? 0 : 1;
}
