// Trie — complete interview implementation (C++17).
//
// Compile:  g++ -std=c++17 -Wall -o trie trie/trie.cpp
// Run:      ./trie

#include <iostream>
#include <string>
#include <vector>
#include <unordered_map>
#include <algorithm>
#include <functional>
#include <sstream>

using namespace std;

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

    bool remove(const string& word) {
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

// ---------------------------------------------------------------------------
// Interview patterns
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

static int allPass = 1;

void expectBool(bool actual, bool expected, const string& name) {
    bool ok = actual == expected;
    if (!ok) allPass = 0;
    cout << "  [" << (ok ? "PASS" : "FAIL") << "] " << name
         << ": got " << (actual ? "true" : "false")
         << ", expected " << (expected ? "true" : "false") << "\n";
}

void expectInt(int actual, int expected, const string& name) {
    bool ok = actual == expected;
    if (!ok) allPass = 0;
    cout << "  [" << (ok ? "PASS" : "FAIL") << "] " << name
         << ": got " << actual << ", expected " << expected << "\n";
}

void expectWords(const vector<string>& actual, const vector<string>& expected, const string& name) {
    bool ok = actual == expected;
    if (!ok) allPass = 0;
    cout << "  [" << (ok ? "PASS" : "FAIL") << "] " << name << ": got [";
    for (size_t i = 0; i < actual.size(); i++) cout << (i ? ", " : "") << actual[i];
    cout << "], expected [";
    for (size_t i = 0; i < expected.size(); i++) cout << (i ? ", " : "") << expected[i];
    cout << "]\n";
}

int main() {
    cout << "== basic operations ==\n";
    Trie trie;
    trie.insert("apple");
    expectBool(trie.search("apple"), true, "search apple");
    expectBool(trie.search("app"), false, "search app (prefix only)");
    expectBool(trie.startsWith("app"), true, "starts_with app");
    trie.insert("app");
    expectBool(trie.search("app"), true, "search app after insert");
    expectBool(trie.search("aple"), false, "search aple");
    expectBool(trie.startsWith("zz"), false, "starts_with zz");

    cout << "== counts ==\n";
    vector<string> words = {"a", "and", "ant", "an", "ape", "apple", "bat"};
    Trie trie2;
    for (const string& w : words) trie2.insert(w);
    expectInt(trie2.countWordsWithPrefix(""), 7, "count all words");
    expectInt(trie2.countWordsWithPrefix("an"), 3, "count prefix 'an' (and, ant, an)");
    expectInt(trie2.countWordsWithPrefix("a"), 6, "count prefix 'a'");
    expectInt(trie2.countWordsWithPrefix("z"), 0, "count prefix 'z'");

    cout << "== autocomplete ==\n";
    expectWords(trie2.autocomplete("an"), {"an", "and", "ant"}, "autocomplete 'an'");
    expectWords(trie2.autocomplete("ap"), {"ape", "apple"}, "autocomplete 'ap'");
    expectWords(trie2.autocomplete("zz"), {}, "autocomplete 'zz'");
    expectWords(trie2.autocomplete(""), {"a", "an", "and", "ant", "ape", "apple", "bat"}, "autocomplete all");

    cout << "== delete ==\n";
    expectBool(trie2.remove("an"), true, "delete 'an'");
    expectBool(trie2.search("an"), false, "search 'an' deleted");
    expectBool(trie2.search("and"), true, "'and' still present");
    expectBool(trie2.search("ant"), true, "'ant' still present");
    expectInt(trie2.countWordsWithPrefix("an"), 2, "count prefix 'an' after delete");
    expectBool(trie2.remove("and"), true, "delete 'and'");
    expectBool(trie2.remove("ant"), true, "delete 'ant'");
    expectBool(trie2.remove("missing"), false, "delete missing word");
    expectBool(trie2.startsWith("an"), false, "starts_with 'an' after pruning");

    cout << "== wildcard search (LC 211) ==\n";
    WordDictionary wd;
    for (const string& w : {"bad", "dad", "mad"}) wd.addWord(w);
    expectBool(wd.search("pad"), false, "search pad");
    expectBool(wd.search("bad"), true, "search bad");
    expectBool(wd.search(".ad"), true, "search .ad");
    expectBool(wd.search("b.."), true, "search b..");

    cout << "== word search II (LC 212) ==\n";
    vector<vector<char>> board = {
        {'o', 'a', 'a', 'n'},
        {'e', 't', 'a', 'e'},
        {'i', 'h', 'k', 'r'},
        {'i', 'f', 'l', 'v'}
    };
    expectWords(findWords(board, {"oath", "pea", "eat", "rain"}), {"eat", "oath"},
                "find words in board");

    cout << "== replace words (LC 648) ==\n";
    string sentence = replaceWords({"cat", "bat", "rat"},
                                   "the cattle was rattled by the battery");
    expectBool(sentence == "the cat was rat by the bat", true,
               "replace words -> '" + sentence + "'");

    cout << "\n" << (allPass ? "ALL TESTS PASSED" : "SOME TESTS FAILED") << "\n";
    return allPass ? 0 : 1;
}
