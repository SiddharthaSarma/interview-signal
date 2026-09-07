// Trie — complete interview implementation (TypeScript).
//
// Run:      npx ts-node trie/trie.ts
// Or:       tsc --strict trie/trie.ts && node trie/trie.js

declare const process: { exit(code?: number): void };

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

// ---------------------------------------------------------------------------
// Interview patterns
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

let allPass = true;

function expectBool(actual: boolean, expected: boolean, name: string): void {
    const ok = actual === expected;
    if (!ok) allPass = false;
    console.log(`  [${ok ? 'PASS' : 'FAIL'}] ${name}: got ${actual}, expected ${expected}`);
}

function expectInt(actual: number, expected: number, name: string): void {
    const ok = actual === expected;
    if (!ok) allPass = false;
    console.log(`  [${ok ? 'PASS' : 'FAIL'}] ${name}: got ${actual}, expected ${expected}`);
}

function expectWords(actual: string[], expected: string[], name: string): void {
    const ok = JSON.stringify(actual) === JSON.stringify(expected);
    if (!ok) allPass = false;
    console.log(`  [${ok ? 'PASS' : 'FAIL'}] ${name}: got [${actual}], expected [${expected}]`);
}

console.log('== basic operations ==');
const trie = new Trie();
trie.insert('apple');
expectBool(trie.search('apple'), true, 'search apple');
expectBool(trie.search('app'), false, 'search app (prefix only)');
expectBool(trie.startsWith('app'), true, 'starts_with app');
trie.insert('app');
expectBool(trie.search('app'), true, 'search app after insert');
expectBool(trie.search('aple'), false, 'search aple');
expectBool(trie.startsWith('zz'), false, 'starts_with zz');

console.log('== counts ==');
const words = ['a', 'and', 'ant', 'an', 'ape', 'apple', 'bat'];
const trie2 = new Trie();
for (const w of words) trie2.insert(w);
expectInt(trie2.countWordsWithPrefix(''), 7, 'count all words');
expectInt(trie2.countWordsWithPrefix('an'), 3, "count prefix 'an' (and, ant, an)");
expectInt(trie2.countWordsWithPrefix('a'), 6, "count prefix 'a'");
expectInt(trie2.countWordsWithPrefix('z'), 0, "count prefix 'z'");

console.log('== autocomplete ==');
expectWords(trie2.autocomplete('an'), ['an', 'and', 'ant'], "autocomplete 'an'");
expectWords(trie2.autocomplete('ap'), ['ape', 'apple'], "autocomplete 'ap'");
expectWords(trie2.autocomplete('zz'), [], "autocomplete 'zz'");
expectWords(trie2.autocomplete(''), ['a', 'an', 'and', 'ant', 'ape', 'apple', 'bat'], 'autocomplete all');

console.log('== delete ==');
expectBool(trie2.delete('an'), true, "delete 'an'");
expectBool(trie2.search('an'), false, "search 'an' deleted");
expectBool(trie2.search('and'), true, "'and' still present");
expectBool(trie2.search('ant'), true, "'ant' still present");
expectInt(trie2.countWordsWithPrefix('an'), 2, "count prefix 'an' after delete");
expectBool(trie2.delete('and'), true, "delete 'and'");
expectBool(trie2.delete('ant'), true, "delete 'ant'");
expectBool(trie2.delete('missing'), false, 'delete missing word');
expectBool(trie2.startsWith('an'), false, "starts_with 'an' after pruning");

console.log('== wildcard search (LC 211) ==');
const wd = new WordDictionary();
for (const w of ['bad', 'dad', 'mad']) wd.addWord(w);
expectBool(wd.search('pad'), false, 'search pad');
expectBool(wd.search('bad'), true, 'search bad');
expectBool(wd.search('.ad'), true, 'search .ad');
expectBool(wd.search('b..'), true, 'search b..');

console.log('== word search II (LC 212) ==');
const board = [['o', 'a', 'a', 'n'], ['e', 't', 'a', 'e'], ['i', 'h', 'k', 'r'], ['i', 'f', 'l', 'v']];
expectWords(findWords(board, ['oath', 'pea', 'eat', 'rain']), ['eat', 'oath'], 'find words in board');

console.log('== replace words (LC 648) ==');
const sentence = replaceWords(['cat', 'bat', 'rat'], 'the cattle was rattled by the battery');
expectBool(sentence === 'the cat was rat by the bat', true, `replace words -> '${sentence}'`);

console.log('');
console.log(allPass ? 'ALL TESTS PASSED' : 'SOME TESTS FAILED');
process.exit(allPass ? 0 : 1);
