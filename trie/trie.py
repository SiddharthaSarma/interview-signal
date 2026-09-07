"""Trie — complete interview implementation (Python).

Run:  python3 trie/trie.py
"""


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


# ---------------------------------------------------------------------------
# Interview patterns
# ---------------------------------------------------------------------------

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


# ---------------------------------------------------------------------------
# Tests
# ---------------------------------------------------------------------------

def expect(actual, expected, name):
    ok = actual == expected
    print(f"  [{'PASS' if ok else 'FAIL'}] {name}: got {actual}, expected {expected}")
    return ok


def main():
    all_pass = True

    print("== basic operations ==")
    trie = Trie()
    trie.insert("apple")
    all_pass &= expect(trie.search("apple"), True, "search apple")
    all_pass &= expect(trie.search("app"), False, "search app (prefix only)")
    all_pass &= expect(trie.starts_with("app"), True, "starts_with app")
    trie.insert("app")
    all_pass &= expect(trie.search("app"), True, "search app after insert")
    all_pass &= expect(trie.search("aple"), False, "search aple")
    all_pass &= expect(trie.starts_with("zz"), False, "starts_with zz")

    print("== counts ==")
    words = ["a", "and", "ant", "an", "ape", "apple", "bat"]
    trie2 = Trie()
    for w in words:
        trie2.insert(w)
    all_pass &= expect(trie2.count_words_with_prefix(""), len(words), "count all words")
    all_pass &= expect(trie2.count_words_with_prefix("an"), 3, "count prefix 'an' (and, ant, an)")
    all_pass &= expect(trie2.count_words_with_prefix("a"), 6, "count prefix 'a'")
    all_pass &= expect(trie2.count_words_with_prefix("z"), 0, "count prefix 'z'")

    print("== autocomplete ==")
    all_pass &= expect(trie2.autocomplete("an"), ["an", "and", "ant"], "autocomplete 'an'")
    all_pass &= expect(trie2.autocomplete("ap"), ["ape", "apple"], "autocomplete 'ap'")
    all_pass &= expect(trie2.autocomplete("zz"), [], "autocomplete 'zz'")
    all_pass &= expect(trie2.autocomplete(""), sorted(words), "autocomplete all")

    print("== delete ==")
    all_pass &= expect(trie2.delete("an"), True, "delete 'an'")
    all_pass &= expect(trie2.search("an"), False, "search 'an' deleted")
    all_pass &= expect(trie2.search("and"), True, "'and' still present")
    all_pass &= expect(trie2.search("ant"), True, "'ant' still present")
    all_pass &= expect(trie2.count_words_with_prefix("an"), 2, "count prefix 'an' after delete")
    all_pass &= expect(trie2.delete("and"), True, "delete 'and'")
    all_pass &= expect(trie2.delete("ant"), True, "delete 'ant'")
    all_pass &= expect(trie2.delete("missing"), False, "delete missing word")
    all_pass &= expect(trie2.starts_with("an"), False, "starts_with 'an' after pruning")

    print("== wildcard search (LC 211) ==")
    wd = WordDictionary()
    for w in ["bad", "dad", "mad"]:
        wd.add_word(w)
    all_pass &= expect(wd.search("pad"), False, "search pad")
    all_pass &= expect(wd.search("bad"), True, "search bad")
    all_pass &= expect(wd.search(".ad"), True, "search .ad")
    all_pass &= expect(wd.search("b.."), True, "search b..")

    print("== word search II (LC 212) ==")
    board = [list("oaan"), list("etae"), list("ihkr"), list("iflv")]
    all_pass &= expect(find_words(board, ["oath", "pea", "eat", "rain"]),
                       ["eat", "oath"], "find words in board")

    print("== replace words (LC 648) ==")
    sentence = replace_words(["cat", "bat", "rat"],
                             "the cattle was rattled by the battery")
    all_pass &= expect(sentence, "the cat was rat by the bat", "replace words")

    print()
    print("ALL TESTS PASSED" if all_pass else "SOME TESTS FAILED")
    return 0 if all_pass else 1


if __name__ == "__main__":
    raise SystemExit(main())