# Tries — Complete Interview Guide

## Table of Contents
1. [What is a Trie?](#what-is-a-trie)
2. [Trie Terminology](#trie-terminology)
3. [Trie vs Hash Map vs BST](#trie-vs-hash-map-vs-bst)
4. [Node Structure](#node-structure)
5. [Core Operations](#core-operations)
6. [Common Patterns & Problems](#common-patterns--problems)
7. [Applications](#applications)
8. [Time & Space Complexity](#time--space-complexity)
9. [Quick Reference](#quick-reference)
10. [Interview Q&A](#interview-q--a)
11. [Implementations](#implementations)

---

## What is a Trie?

A **trie** (pronounced "try", from *re*trie*val*) is a **tree-based data structure** that stores strings **character-by-character** so that **shared prefixes are stored exactly once**.

Every path from the root to a **★ end** node spells out a stored word. The same prefix is never duplicated:

```mermaid
flowchart TD
    R(("root")) --> A(("a"))
    R --> B(("b"))
    A --> P1(("p"))
    P1 --> P2(("p"))
    P2 --> L(("l"))
    L --> E(("e"))
    P2 --> S1(("★ end"))
    B --> A2(("a"))
    A2 --> T(("t"))
    T --> S2(("★ end"))
```

Stores: `"apple"`, `"app"`, `"bat"`. The `★` marks a node where a complete word ends.

**Why tries matter in interviews:**
- **Prefix queries are O(L)** — no scanning, no hashing of every key. A hash map can't answer "what starts with `ap`?" at all.
- **Autocomplete / spell check / IP routing** are all prefix problems — a trie is the natural fit.
- **Sorted iteration** for free — a DFS visits words in lexicographic order.
- The worst-case time of every core operation is **independent of the number of words stored** (N): it depends only on word length (L).

### Key property: prefix sharing

Inserting `"apple"` then `"app"` shares the `a → p → p` path — only the `★ end` marker is added. Compare:

| | Insert `"apple"` | Then insert `"app"` |
|--|-----------------|---------------------|
| **Trie** | creates a-p-p-l-e | reuses a-p-p, just marks ★ end |
| **Hash map** | stores `"apple"` | stores a second full key |

---

## Trie Terminology

| Term | Meaning |
|------|---------|
| **Root** | Empty starting node; represents the empty prefix `""` |
| **Edge** | One character; labeled by that character |
| **Node** | A prefix of some stored word (path from root) |
| **Child** | Next character in a word |
| **★ end node** | Node marking the end of a complete word (`is_end = True`) |
| **Word** | Any path from root to a ★ end node |
| **Prefix** | Any ancestor path — may or may not end at ★ |
| **Leaf** | Node with no children |
| **Sharing** | When two words share leading characters, they share nodes |

**Key subtlety:** a node can be BOTH a ★ end and have children — `"app"` is a word, but `"apple"` continues through the same node. This is why `search` must check `is_end`, not just "path exists".

---

## Trie vs Hash Map vs BST

| Aspect | Trie | Hash Map | BST |
|--------|------|----------|-----|
| Prefix queries (`startsWith`) | **O(L)** — natural | ❌ Not supported | O(L + log N) — needs range scan |
| Autocomplete / sorted order | **O(L + M)** — DFS gives sorted | ❌ No order | O(L + M) — inorder, more overhead |
| Exact lookup | O(L) | O(1) avg | O(log N) |
| Worst-case lookup | **O(L) — guaranteed** | O(L) to hash, collisions possible | O(N) if skewed |
| Space | Shares prefixes | Full key per entry | Full key per node |
| Empty-string key | Handled by root's `is_end` | Trivial | Awkward |
| Use case | Autocomplete, spell check, routing | General key-value | Ordered data, range queries |

**Memory caveat:** a naive trie stores a pointer map per node — with 26 letters that's ~26 pointers per node (often less with hash maps / arrays per node). For random (non-prefix-sharing) data a trie uses **more** memory than a hash map; its win is *time for prefix ops*, not space.

---

## Node Structure

Each node stores: a map of **character → child**, an **is_end** flag, and (optionally) a **count** of words passing through — the count is what makes "how many words start with this prefix?" an O(L) answer.

```mermaid
flowchart TD
    N(("node")) --> C1(("c"))
    N --> C2(("h"))
    N --> C3(("s"))
```

**Python**
```python
class TrieNode:
    def __init__(self):
        self.children = {}   # char -> TrieNode
        self.is_end = False  # a word ends here?
        self.count = 0       # words passing through (for counting / kth-string)
```

**C++**
```cpp
class TrieNode {
public:
    unordered_map<char, TrieNode*> children;
    bool isEnd = false;
    int count = 0;  // words passing through (for counting / kth-string)
};
```

**TypeScript**
```typescript
class TrieNode {
    children = new Map<string, TrieNode>();
    isEnd = false;
    count = 0;  // words passing through (for counting / kth-string)
}
```

---

## Core Operations

All operations walk the tree from the root, one character at a time — **O(L)** where L is the word/prefix length. Nothing depends on the total number of words N.

| Operation | What it does | Time |
|-----------|--------------|------|
| `insert(word)` | Add a word, creating nodes as needed | O(L) |
| `search(word)` | True only if the exact word is stored | O(L) |
| `startsWith(prefix)` | True if any stored word has this prefix | O(L) |
| `countWordsWithPrefix(prefix)` | How many stored words have this prefix | O(L) |
| `delete(word)` | Remove an exact word, pruning dead nodes | O(L) |
| `autocomplete(prefix)` | All words with this prefix, sorted | O(L + M) |

```mermaid
flowchart TD
    R(("root")) --> A(("a"))
    R --> B(("b"))
    A --> P1(("p"))
    P1 --> P2(("p"))
    P2 --> L(("l"))
    L --> E(("e"))
    P2 --> S1(("★ end"))
    B --> A2(("a"))
    A2 --> T(("t"))
    T --> S2(("★ end"))
```

**Full implementation** (also in `trie/trie.py`, `trie/trie.cpp`, `trie/trie.ts`):

**Python**
```python
class TrieNode:
    def __init__(self):
        self.children = {}
        self.is_end = False
        # Number of words that pass through this node (for counting / kth-string).
        self.count = 0


class Trie:
    def __init__(self):
        self.root = TrieNode()

    def insert(self, word):
        """Insert a word into the trie."""
        node = self.root
        node.count += 1  # the root counts every word (empty prefix)
        for ch in word:
            if ch not in node.children:
                node.children[ch] = TrieNode()
            node = node.children[ch]
            node.count += 1
        node.is_end = True

    def search(self, word):
        """Return True if the exact word is present (not just a prefix)."""
        node = self.root
        for ch in word:
            if ch not in node.children:
                return False
            node = node.children[ch]
        return node.is_end

    def starts_with(self, prefix):
        """Return True if any word starts with the given prefix."""
        node = self.root
        for ch in prefix:
            if ch not in node.children:
                return False
            node = node.children[ch]
        return True

    def count_words_with_prefix(self, prefix):
        """Return how many distinct inserted words start with prefix."""
        node = self.root
        for ch in prefix:
            if ch not in node.children:
                return 0
            node = node.children[ch]
        return node.count

    def delete(self, word):
        """Delete an exact word; return True if it was removed."""
        return self._delete(self.root, word, 0)

    def _delete(self, node, word, depth):
        if depth == len(word):
            if not node.is_end:
                return False
            node.is_end = False
            return True
        ch = word[depth]
        if ch not in node.children:
            return False
        removed = self._delete(node.children[ch], word, depth + 1)
        if removed:
            node.children[ch].count -= 1
            if node.children[ch].count == 0 and not node.children[ch].is_end \
                    and not node.children[ch].children:
                del node.children[ch]
        return removed

    def autocomplete(self, prefix):
        """Return all words that start with prefix, in lexicographic order."""
        node = self.root
        for ch in prefix:
            if ch not in node.children:
                return []
            node = node.children[ch]

        def collect(n, built):
            words = []
            if n.is_end:
                words.append(built)
            for ch in sorted(n.children):
                words.extend(collect(n.children[ch], built + ch))
            return words

        return collect(node, prefix)
```

**C++**
```cpp
class TrieNode {
public:
    unordered_map<char, TrieNode*> children;
    bool isEnd = false;
    // Number of words that pass through this node (for counting / kth-string).
    int count = 0;
    ~TrieNode() {
        for (auto& [ch, child] : children) delete child;
    }
};

class Trie {
public:
    Trie() : root(new TrieNode()) {}
    ~Trie() { delete root; }

    void insert(const string& word) {
        TrieNode* node = root;
        node->count++;  // the root counts every word (empty prefix)
        for (char ch : word) {
            if (!node->children.count(ch)) node->children[ch] = new TrieNode();
            node = node->children[ch];
            node->count++;
        }
        node->isEnd = true;
    }

    bool search(const string& word) const {
        const TrieNode* node = root;
        for (char ch : word) {
            auto it = node->children.find(ch);
            if (it == node->children.end()) return false;
            node = it->second;
        }
        return node->isEnd;
    }

    bool startsWith(const string& prefix) const {
        const TrieNode* node = root;
        for (char ch : prefix) {
            auto it = node->children.find(ch);
            if (it == node->children.end()) return false;
            node = it->second;
        }
        return true;
    }

    int countWordsWithPrefix(const string& prefix) const {
        const TrieNode* node = root;
        for (char ch : prefix) {
            auto it = node->children.find(ch);
            if (it == node->children.end()) return 0;
            node = it->second;
        }
        return node->count;
    }

    bool remove(const string& word) {  // 'delete' is a C++ keyword — hence remove
        return removeHelper(root, word, 0);
    }

    vector<string> autocomplete(const string& prefix) const {
        const TrieNode* node = root;
        for (char ch : prefix) {
            auto it = node->children.find(ch);
            if (it == node->children.end()) return {};
            node = it->second;
        }
        vector<string> words;
        collect(node, prefix, words);
        return words;
    }

private:
    TrieNode* root;

    bool removeHelper(TrieNode* node, const string& word, size_t depth) {
        if (depth == word.size()) {
            if (!node->isEnd) return false;
            node->isEnd = false;
            return true;
        }
        char ch = word[depth];
        auto it = node->children.find(ch);
        if (it == node->children.end()) return false;
        bool removed = removeHelper(it->second, word, depth + 1);
        if (removed) {
            it->second->count--;
            if (it->second->count == 0 && !it->second->isEnd && it->second->children.empty()) {
                delete it->second;
                node->children.erase(it);
            }
        }
        return removed;
    }

    static void collect(const TrieNode* node, const string& built, vector<string>& words) {
        if (node->isEnd) words.push_back(built);
        vector<char> keys;
        keys.reserve(node->children.size());
        for (const auto& [ch, child] : node->children) keys.push_back(ch);
        sort(keys.begin(), keys.end());
        for (char ch : keys) collect(node->children.at(ch), built + ch, words);
    }
};
```

**TypeScript**
```typescript
class TrieNode {
    children = new Map<string, TrieNode>();
    isEnd = false;
    // Number of words that pass through this node (for counting / kth-string).
    count = 0;
}

class Trie {
    private root = new TrieNode();

    insert(word: string): void {
        let node = this.root;
        node.count++;  // the root counts every word (empty prefix)
        for (const ch of word) {
            if (!node.children.has(ch)) node.children.set(ch, new TrieNode());
            node = node.children.get(ch)!;
            node.count++;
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

    countWordsWithPrefix(prefix: string): number {
        let node = this.root;
        for (const ch of prefix) {
            if (!node.children.has(ch)) return 0;
            node = node.children.get(ch)!;
        }
        return node.count;
    }

    delete(word: string): boolean {
        return this.deleteHelper(this.root, word, 0);
    }

    autocomplete(prefix: string): string[] {
        let node = this.root;
        for (const ch of prefix) {
            if (!node.children.has(ch)) return [];
            node = node.children.get(ch)!;
        }
        const words: string[] = [];
        this.collect(node, prefix, words);
        return words;
    }

    private deleteHelper(node: TrieNode, word: string, depth: number): boolean {
        if (depth === word.length) {
            if (!node.isEnd) return false;
            node.isEnd = false;
            return true;
        }
        const ch = word[depth];
        const child = node.children.get(ch);
        if (!child) return false;
        const removed = this.deleteHelper(child, word, depth + 1);
        if (removed) {
            child.count--;
            if (child.count === 0 && !child.isEnd && child.children.size === 0) {
                node.children.delete(ch);
            }
        }
        return removed;
    }

    private collect(node: TrieNode, built: string, words: string[]): void {
        if (node.isEnd) words.push(built);
        for (const ch of [...node.children.keys()].sort()) {
            this.collect(node.children.get(ch)!, built + ch, words);
        }
    }
}
```

### Insert — walk & create

1. Start at the root.
2. For each character: follow the edge; **create the node if it doesn't exist**.
3. At the end, set `is_end = True`.

Inserting `"app"` after `"apple"` reuses the whole `a → p → p` path — only the ★ marker is added. Inserting `"bat"` creates `b → a → t` fresh.

### Search — walk & require ★

`search` and `startsWith` differ by **exactly one line**:

| | `search("app")` | `startsWith("app")` |
|--|-----------------|---------------------|
| Path `a→p→p` exists? | Yes | Yes |
| `is_end` at the node? | **Required** | Not required |
| Result | False (unless `"app"` was inserted) | True |

### Count words with a prefix — the `count` field

Every `insert` increments `count` on **every node along the path** (including the root). So the `count` at any node = number of words passing through it:

```
trie2 = insert("a", "and", "ant", "an", "ape", "apple", "bat")

countWordsWithPrefix("an") = 3   # and, ant, an
countWordsWithPrefix("a")  = 6
countWordsWithPrefix("")   = 7   # root counts every word
```

This makes **kth lexicographic string** and frequency queries O(L).

### Delete — three cases

1. **Word isn't stored** → return False.
2. **Word is a prefix of others** (`"app"` when `"apple"` exists) → just clear `is_end`; keep the path.
3. **Word's nodes are no longer used by anything** → unlink them bottom-up.

The recursive version (above) returns whether the child subtree changed, then **prunes a node only when `count == 0 && not is_end && no children`** — so shared prefixes survive.

### Autocomplete — DFS from the prefix node

1. Walk to the prefix node (O(L)) — missing edge → no results.
2. DFS all descendants, visiting children in sorted order for lexicographic output.
3. Every ★ end node you hit is a completed word.

`autocomplete("ap")` on `{ape, apple, bat}` → `["ape", "apple"]`. Time is O(L + M) where M is the total size of the matched words.

---

## Common Patterns & Problems

### Pattern 1: Wildcard Search — LC 211 "Design Add and Search Words"

`'.'` matches any single character. Walk the trie normally; on a `.`, **branch to every child** (backtracking). At the end, `is_end` must be true.

```
addWord("bad")            WordDictionary
search("b..") → True      root → b → (any) → (any) → ★
search("pad") → False
search(".ad") → True
```

**Python**
```python
class WordDictionary:
    """LC 211 — add words + wildcard search ('.' matches any single char)."""

    def __init__(self):
        self.root = TrieNode()

    def add_word(self, word):
        node = self.root
        for ch in word:
            if ch not in node.children:
                node.children[ch] = TrieNode()
            node = node.children[ch]
        node.is_end = True

    def search(self, word):
        def match(node, i):
            if i == len(word):
                return node.is_end
            ch = word[i]
            if ch == '.':
                return any(match(child, i + 1) for child in node.children.values())
            if ch not in node.children:
                return False
            return match(node.children[ch], i + 1)

        return match(self.root, 0)
```

**C++**
```cpp
class WordDictionary {
public:
    ~WordDictionary() { delete root; }

    void addWord(const string& word) {
        TrieNode* node = root;
        for (char ch : word) {
            if (!node->children.count(ch)) node->children[ch] = new TrieNode();
            node = node->children[ch];
        }
        node->isEnd = true;
    }

    bool search(const string& word) const { return match(root, word, 0); }

private:
    TrieNode* root = new TrieNode();

    static bool match(const TrieNode* node, const string& word, size_t i) {
        if (i == word.size()) return node->isEnd;
        char ch = word[i];
        if (ch == '.') {
            for (const auto& [key, child] : node->children) {
                (void)key;
                if (match(child, word, i + 1)) return true;
            }
            return false;
        }
        auto it = node->children.find(ch);
        return it != node->children.end() && match(it->second, word, i + 1);
    }
};
```

**TypeScript**
```typescript
class WordDictionary {
    private root = new TrieNode();

    addWord(word: string): void {
        let node = this.root;
        for (const ch of word) {
            if (!node.children.has(ch)) node.children.set(ch, new TrieNode());
            node = node.children.get(ch)!;
        }
        node.isEnd = true;
    }

    search(word: string): boolean {
        const match = (node: TrieNode, i: number): boolean => {
            if (i === word.length) return node.isEnd;
            const ch = word[i];
            if (ch === '.') {
                for (const child of node.children.values()) {
                    if (match(child, i + 1)) return true;
                }
                return false;
            }
            const child = node.children.get(ch);
            return !!child && match(child, i + 1);
        };
        return match(this.root, 0);
    }
}
```

### Pattern 2: Word Search II — LC 212

Given a 4-direction grid and a dictionary, return every word that can be traced on the grid. **Naive**: run DFS per word — O(words × grid × paths). **Trie**: build one trie, run a single DFS over the grid that follows trie edges.

| Board | Dictionary → result |
|-------|---------------------|
| o a a n | `["oath","pea","eat","rain"]` |
| e t a e | → `["eat","oath"]` |
| i h k r | |
| i f l v | |

**Algorithm:** for each cell, DFS neighbors while the current path stays a trie prefix. When you reach a ★ end, record the word and **clear `is_end`** so each word is emitted once (a visited-cell marker `#` prevents cycles).

**Python**
```python
def find_words(board, words):
    """LC 212 — all dictionary words traceable in the character grid."""
    trie = Trie()
    for w in words:
        trie.insert(w)

    rows, cols = len(board), len(board[0])
    found = []

    def dfs(r, c, node, path):
        ch = board[r][c]
        if ch not in node.children:
            return
        node = node.children[ch]
        path += ch
        if node.is_end:
            found.append(path)
            node.is_end = False  # record each word once
        board[r][c] = '#'
        for dr, dc in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nr, nc = r + dr, c + dc
            if 0 <= nr < rows and 0 <= nc < cols:
                dfs(nr, nc, node, path)
        board[r][c] = ch

    for r in range(rows):
        for c in range(cols):
            dfs(r, c, trie.root, '')
    return sorted(found)
```

**C++**
```cpp
vector<string> findWords(vector<vector<char>>& board, const vector<string>& words) {
    TrieNode trieRoot;
    for (const string& w : words) {
        TrieNode* node = &trieRoot;
        for (char ch : w) {
            if (!node->children.count(ch)) node->children[ch] = new TrieNode();
            node = node->children[ch];
        }
        node->isEnd = true;
    }

    int rows = board.size(), cols = board[0].size();
    vector<string> found;
    string path;

    function<void(int, int, TrieNode*)> dfs = [&](int r, int c, TrieNode* node) {
        char ch = board[r][c];
        auto it = node->children.find(ch);
        if (it == node->children.end()) return;
        TrieNode* next = it->second;
        path.push_back(ch);
        if (next->isEnd) {
            found.push_back(path);
            next->isEnd = false;  // record each word once
        }
        board[r][c] = '#';
        int dr[] = {1, -1, 0, 0}, dc[] = {0, 0, 1, -1};
        for (int d = 0; d < 4; d++) {
            int nr = r + dr[d], nc = c + dc[d];
            if (nr >= 0 && nr < rows && nc >= 0 && nc < cols) dfs(nr, nc, next);
        }
        board[r][c] = ch;
        path.pop_back();
    };

    for (int r = 0; r < rows; r++)
        for (int c = 0; c < cols; c++) dfs(r, c, &trieRoot);

    sort(found.begin(), found.end());
    return found;
}
```

**TypeScript**
```typescript
function findWords(board: string[][], words: string[]): string[] {
    const trieRoot = new TrieNode();
    for (const w of words) {
        let node = trieRoot;
        for (const ch of w) {
            if (!node.children.has(ch)) node.children.set(ch, new TrieNode());
            node = node.children.get(ch)!;
        }
        node.isEnd = true;
    }

    const rows = board.length, cols = board[0].length;
    const found: string[] = [];
    let path = '';

    const dfs = (r: number, c: number, node: TrieNode): void => {
        const ch = board[r][c];
        const next = node.children.get(ch);
        if (!next) return;
        path += ch;
        if (next.isEnd) {
            found.push(path);
            next.isEnd = false;  // record each word once
        }
        board[r][c] = '#';
        for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
            const nr = r + dr, nc = c + dc;
            if (nr >= 0 && nr < rows && nc >= 0 && nc < cols) dfs(nr, nc, next);
        }
        board[r][c] = ch;
        path = path.slice(0, -1);
    };

    for (let r = 0; r < rows; r++)
        for (let c = 0; c < cols; c++) dfs(r, c, trieRoot);
    return found.sort();
}
```

### Pattern 3: Replace Words — LC 648

Replace each sentence word with its **shortest dictionary root** that prefixes it. Walk the word through the trie; the **first node where `is_end` is true** is the answer.

```
dictionary = ["cat", "bat", "rat"]
"the cattle was rattled by the battery"
→ "the cat was rat by the bat"
```

**Python**
```python
def replace_words(dictionary, sentence):
    """LC 648 — replace each sentence word by its shortest root prefix."""
    trie = Trie()
    for root in dictionary:
        trie.insert(root)

    def shortest_root(word):
        node = trie.root
        for i, ch in enumerate(word):
            if node.is_end:
                return word[:i]
            if ch not in node.children:
                return word
            node = node.children[ch]
        return word

    return ' '.join(shortest_root(w) for w in sentence.split())
```

**C++**
```cpp
string replaceWords(const vector<string>& dictionary, const string& sentence) {
    TrieNode trieRoot;
    for (const string& rootWord : dictionary) {
        TrieNode* node = &trieRoot;
        for (char ch : rootWord) {
            if (!node->children.count(ch)) node->children[ch] = new TrieNode();
            node = node->children[ch];
        }
        node->isEnd = true;
    }

    auto shortestRoot = [&](const string& word) {
        const TrieNode* node = &trieRoot;
        for (size_t i = 0; i < word.size(); i++) {
            if (node->isEnd) return word.substr(0, i);
            auto it = node->children.find(word[i]);
            if (it == node->children.end()) return word;
            node = it->second;
        }
        return word;
    };

    istringstream iss(sentence);
    string result, word;
    bool first = true;
    while (iss >> word) {
        if (!first) result += ' ';
        result += shortestRoot(word);
        first = false;
    }
    return result;
}
```

**TypeScript**
```typescript
function replaceWords(dictionary: string[], sentence: string): string {
    const trieRoot = new TrieNode();
    for (const root of dictionary) {
        let node = trieRoot;
        for (const ch of root) {
            if (!node.children.has(ch)) node.children.set(ch, new TrieNode());
            node = node.children.get(ch)!;
        }
        node.isEnd = true;
    }

    const shortestRoot = (word: string): string => {
        let node = trieRoot;
        for (let i = 0; i < word.length; i++) {
            if (node.isEnd) return word.slice(0, i);
            const child = node.children.get(word[i]);
            if (!child) return word;
            node = child;
        }
        return word;
    };

    return sentence.split(' ').map(shortestRoot).join(' ');
}
```

---

## Applications

- **Autocomplete / typeahead** — prefix lookup + DFS (search engines, IDEs, keyboards)
- **Spell check & correction** — nearest valid word in the trie
- **IP routing (longest prefix match)** — CIDR tables are prefix trees
- **T9 / predictive text** — walk digits to candidate words
- **Dictionary / word games** — Boggle/Word Search style problems (LC 212)
- **Counting with prefixes** — frequency by prefix, kth lexicographic string
- **Compressed variants** — a **radix tree / Patricia trie** merges single-child chains to save space

---

## Time & Space Complexity

Let **N** = number of words, **L** = word length, **A** = alphabet size, **M** = size of autocomplete output.

| Operation | Time | Extra space |
|-----------|------|-------------|
| Insert | O(L) | O(L) new nodes worst case |
| Search | O(L) | O(1) |
| StartsWith | O(L) | O(1) |
| Count words with prefix | O(L) | O(1) |
| Delete | O(L) | O(L) recursion |
| Autocomplete | O(L + M) | O(M) output |
| Wildcard search (LC 211) | O(L · A) worst | O(L) recursion |
| Word Search II (LC 212) | O(cells × 4^L) worst | O(L) recursion + trie |

**Total space:** worst case O(N · L) nodes (no sharing); with prefix sharing it can be far less. Each node costs O(A) for its child map — so a 26-letter trie can be memory-hungry. Mitigations: per-node hash map, compressed paths (radix tree), or an array of 26 children when A is small.

---

## Quick Reference

### When to reach for a trie
- **Prefix queries**: "does anything start with X?", "how many start with X?"
- **Autocomplete / suggestions** over a fixed dictionary
- **Longest common prefix** of a set of strings
- **Dictionary-driven grid search** (Word Search II) — one trie shared by all words
- **Sorted iteration** over strings, without a full sort
- Word problems where many words share a walk path (search pruning)

### Common mistakes
1. **Forgetting `is_end`** — `search("app")` must return False when only `"apple"` is stored
2. **Not incrementing `count` on insert** — prefix counts silently become wrong
3. **Delete without pruning** — never remove a node another word still passes through; check `count == 0 && !is_end && no children`
4. **Case sensitivity** — decide lowercase-only up front; normalizing at insert and search must match
5. **Assuming 26 letters** — digits, `'.'`, spaces and Unicode break fixed-array tries; a hash map of children is the safe default
6. **Search vs startsWith confusion** — off by the `is_end` check, worth a quick test

### Problems by difficulty

**Easy**: Implement Trie (LC 208), Longest Common Prefix (LC 14), Replace Words (LC 648)

**Medium**: Design Add and Search Words (LC 211), Word Search II (LC 212), Top K Frequent Words (LC 692 — heap + trie), Implement Magic Dictionary (LC 676)

**Hard**: Prefix and Suffix Search (LC 745), Kth Smallest in Lexicographical Order (LC 440), Concatenated Words (LC 472), Palindrome Pairs (LC 336)

---

## Interview Q&A

**Q1: When would you choose a trie over a hash map?**
When the workload is **prefix-based** — autocomplete, spell check, IP longest-prefix routing, counting words by prefix. A hash map gives O(1) exact lookup but cannot answer "what starts with X?" without scanning every key. If you only ever need exact membership, a hash map is simpler and usually smaller.

**Q2: Why is search O(L) and not O(1)?**
Reading the word itself takes O(L) — you must visit each character. The trie's advantage is that this cost is **independent of N** (the number of stored words) and of hashing the whole string. So a trie lookup is O(L) worst case with no collision risk.

**Q3: How does autocomplete work end-to-end?**
Walk the trie to the prefix node (O(L)); if a child is missing along the way, return nothing. Then DFS from that node, visiting children in sorted order, and emit every ★ end you reach. The output is already lexicographically sorted.

**Q4: How do you delete a word without breaking others?**
Two-phase recursion. First clear `is_end` on the word's final node. Then, unwinding, remove a node only if it's "dead": no `is_end`, no children, and a `count` of zero. The `count` field (words passing through) is exactly what tells you whether other words still use the node.

**Q5: Why does Word Search II use a trie instead of a hash set?**
With a hash set you'd start a fresh DFS from every cell for every word. The trie lets one DFS over the grid carry **all** words at once — each step is shared by every word that shares that prefix. It also lets you prune instantly the moment the current path is not a prefix of anything.

**Q6: What does the `count` field enable beyond counting?**
Kth lexicographic string — at each node, children are visited in order and subtree counts tell you which child contains the kth word, giving O(L · A) selection. It also makes "how many words start with this prefix" a single O(L) walk instead of a DFS over all descendants.

**Q7: How do you handle case-insensitive or non-English input?**
Normalize once — lowercase at insert time and search time. For Unicode, a per-node hash map keyed by the string character is the robust choice; fixed 26-slot arrays assume lowercase ASCII. For Unicode you might also normalize composed/decomposed forms (NFC/NFD) so "é" always matches.

**Q8: What is a compressed trie and when would you use one?**
A **radix tree / Patricia trie** collapses nodes with a single child into one edge labeled with a substring. It cuts memory dramatically when words share long runs (IP routes, file paths). Trade-off: operations become substring comparisons instead of single-character steps, so code is more complex.

**Q9: Trie vs BST for string dictionaries?**
Trie: O(L) worst-case for every op, prefix queries, sorted DFS output, but potentially more memory. BST: O(log N) balanced, O(N) worst-case, range queries like "words between X and Y" are natural, less memory for random data. Autocomplete ⇒ trie; ordered range queries ⇒ BST.

**Q10: What is the empty string in a trie?**
The empty string is represented by the root's `is_end` flag. `search("")` returns `root.is_end`; `insert("")` sets it. Edge case most implementations forget — and a classic hidden test.

---

## Implementations

Full implementations available in:
- **Python**: `trie/trie.py`
- **C++**: `trie/trie.cpp`
- **TypeScript**: `trie/trie.ts`

### Running Python
```bash
python3 trie/trie.py
```

### Running C++
```bash
g++ -std=c++17 -Wall -o trie trie/trie.cpp
./trie
```
Note: The C++ file includes all necessary headers (`<iostream>`, `<string>`, `<vector>`, `<unordered_map>`, `<algorithm>`, `<functional>`, `<sstream>`).

### Running TypeScript
```bash
npx ts-node trie/trie.ts
# Or compile first:
tsc --strict trie/trie.ts
node trie/trie.js
```

---

*Last Updated: August 2026*
