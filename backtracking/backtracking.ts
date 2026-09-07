// Recursion & Backtracking — complete interview implementation (TypeScript).
//
// Run:      npx ts-node backtracking/backtracking.ts
// Or:       tsc --strict backtracking/backtracking.ts && node backtracking.js

declare const process: { exit(code?: number): void };

// ---------------------------------------------------------------------------
// Core recursion patterns
// ---------------------------------------------------------------------------

function factorial(n: number): number {
    if (n <= 1) return 1;
    return n * factorial(n - 1);
}

function fibonacci(n: number): number {
    const memo = new Map<number, number>();
    const fib = (k: number): number => {
        if (k <= 1) return k;
        if (!memo.has(k)) memo.set(k, fib(k - 1) + fib(k - 2));
        return memo.get(k)!;
    };
    return fib(n);
}

// ---------------------------------------------------------------------------
// Backtracking patterns
// ---------------------------------------------------------------------------

function subsets(nums: number[]): number[][] {
    const result: number[][] = [];
    const path: number[] = [];

    const backtrack = (start: number): void => {
        result.push([...path]);            // every prefix is a subset
        for (let i = start; i < nums.length; i++) {
            path.push(nums[i]);
            backtrack(i + 1);              // next element must come after i
            path.pop();                    // undo the choice
        }
    };

    backtrack(0);
    return result;
}

function permutations(nums: number[]): number[][] {
    const result: number[][] = [];

    const backtrack = (first: number): void => {
        if (first === nums.length) {
            result.push([...nums]);
            return;
        }
        for (let i = first; i < nums.length; i++) {
            [nums[first], nums[i]] = [nums[i], nums[first]];  // choose
            backtrack(first + 1);
            [nums[first], nums[i]] = [nums[i], nums[first]];  // undo
        }
    };

    backtrack(0);
    return result;
}

function combine(n: number, k: number): number[][] {
    const result: number[][] = [];
    const path: number[] = [];

    const backtrack = (start: number): void => {
        if (path.length === k) {
            result.push([...path]);
            return;
        }
        for (let i = start; i <= n; i++) {
            path.push(i);
            backtrack(i + 1);
            path.pop();
        }
    };

    backtrack(1);
    return result;
}

function letterCombinations(digits: string): string[] {
    if (!digits) return [];
    const mapping: Record<string, string> = {
        '2': 'abc', '3': 'def', '4': 'ghi', '5': 'jkl',
        '6': 'mno', '7': 'pqrs', '8': 'tuv', '9': 'wxyz',
    };
    const result: string[] = [];

    const backtrack = (i: number, path: string[]): void => {
        if (i === digits.length) {
            result.push(path.join(''));
            return;
        }
        for (const ch of mapping[digits[i]]) {
            path.push(ch);
            backtrack(i + 1, path);
            path.pop();
        }
    };

    backtrack(0, []);
    return result;
}

function generateParentheses(n: number): string[] {
    const result: string[] = [];

    const backtrack = (openCount: number, closeCount: number, path: string[]): void => {
        if (openCount === n && closeCount === n) {
            result.push(path.join(''));
            return;
        }
        if (openCount < n) {
            path.push('(');
            backtrack(openCount + 1, closeCount, path);
            path.pop();
        }
        if (closeCount < openCount) {
            path.push(')');
            backtrack(openCount, closeCount + 1, path);
            path.pop();
        }
    };

    backtrack(0, 0, []);
    return result;
}

function combinationSum(candidates: number[], target: number): number[][] {
    const result: number[][] = [];

    const backtrack = (start: number, remaining: number, path: number[]): void => {
        if (remaining === 0) {
            result.push([...path]);
            return;
        }
        if (remaining < 0) return;
        for (let i = start; i < candidates.length; i++) {
            path.push(candidates[i]);
            backtrack(i, remaining - candidates[i], path);  // reuse i
            path.pop();
        }
    };

    backtrack(0, target, []);
    return result;
}

function solveNQueens(n: number): string[][] {
    const result: string[][] = [];
    const cols = new Set<number>();
    const diag1 = new Set<number>();  // r + c
    const diag2 = new Set<number>();  // r - c
    const board: string[][] = Array.from({ length: n }, () => Array(n).fill('.'));

    const backtrack = (row: number): void => {
        if (row === n) {
            result.push(board.map(r => r.join('')));
            return;
        }
        for (let col = 0; col < n; col++) {
            if (cols.has(col) || diag1.has(row + col) || diag2.has(row - col)) continue;
            cols.add(col);
            diag1.add(row + col);
            diag2.add(row - col);
            board[row][col] = 'Q';
            backtrack(row + 1);
            board[row][col] = '.';
            cols.delete(col);
            diag1.delete(row + col);
            diag2.delete(row - col);
        }
    };

    backtrack(0);
    return result;
}

function solveSudoku(board: string[][]): boolean {
    const n = 9;

    const isValid = (r: number, c: number, ch: string): boolean => {
        for (let i = 0; i < n; i++) {
            if (board[r][i] === ch || board[i][c] === ch) return false;
        }
        const boxR = Math.floor(r / 3) * 3, boxC = Math.floor(c / 3) * 3;
        for (let i = boxR; i < boxR + 3; i++)
            for (let j = boxC; j < boxC + 3; j++)
                if (board[i][j] === ch) return false;
        return true;
    };

    const backtrack = (): boolean => {
        for (let r = 0; r < n; r++) {
            for (let c = 0; c < n; c++) {
                if (board[r][c] === '.') {
                    for (const ch of '123456789') {
                        if (isValid(r, c, ch)) {
                            board[r][c] = ch;
                            if (backtrack()) return true;
                            board[r][c] = '.';
                        }
                    }
                    return false;
                }
            }
        }
        return true;
    };

    return backtrack();
}

function wordSearch(board: string[][], word: string): boolean {
    const rows = board.length, cols = board[0].length;

    const dfs = (r: number, c: number, i: number): boolean => {
        if (i === word.length) return true;
        if (r < 0 || r >= rows || c < 0 || c >= cols || board[r][c] !== word[i]) return false;
        const tmp = board[r][c];
        board[r][c] = '#';
        const found = dfs(r + 1, c, i + 1) || dfs(r - 1, c, i + 1) ||
                      dfs(r, c + 1, i + 1) || dfs(r, c - 1, i + 1);
        board[r][c] = tmp;
        return found;
    };

    for (let r = 0; r < rows; r++)
        for (let c = 0; c < cols; c++)
            if (dfs(r, c, 0)) return true;
    return false;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

let allPass = true;

function expect(actual: unknown, expected: unknown, name: string): void {
    const ok = JSON.stringify(actual) === JSON.stringify(expected);
    if (!ok) allPass = false;
    console.log(`  [${ok ? 'PASS' : 'FAIL'}] ${name}: got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`);
}

console.log('== recursion basics ==');
expect(factorial(5), 120, 'factorial 5');
expect(factorial(0), 1, 'factorial 0');
expect(fibonacci(10), 55, 'fibonacci 10');

console.log('== subsets ==');
expect(subsets([1, 2, 3]).sort(), [[], [1], [1, 2], [1, 2, 3], [1, 3], [2], [2, 3], [3]].sort(), 'subsets of [1,2,3]');

console.log('== permutations ==');
expect(permutations([1, 2, 3]).sort(), [[1, 2, 3], [1, 3, 2], [2, 1, 3], [2, 3, 1], [3, 1, 2], [3, 2, 1]].sort(), 'permutations of [1,2,3]');

console.log('== combinations ==');
expect(combine(4, 2).sort(), [[1, 2], [1, 3], [1, 4], [2, 3], [2, 4], [3, 4]].sort(), 'combinations 4 choose 2');

console.log('== letter combinations ==');
expect(letterCombinations('23').sort(), ['ad', 'ae', 'af', 'bd', 'be', 'bf', 'cd', 'ce', 'cf'].sort(), 'phone digits 23');

console.log('== generate parentheses ==');
expect(generateParentheses(3).sort(), ['((()))', '(()())', '(())()', '()(())', '()()()'].sort(), 'parentheses for n=3');

console.log('== combination sum ==');
expect(combinationSum([2, 3, 6, 7], 7).sort(), [[2, 2, 3], [7]].sort(), 'combination sum 7');

console.log('== N-Queens ==');
const queens = solveNQueens(4);
expect(queens.length, 2, '4-queens has 2 solutions');
expect(queens[0], ['.Q..', '...Q', 'Q...', '..Q.'], 'first 4-queens board');

console.log('== sudoku ==');
const sudoku = [
    ['5', '3', '.', '.', '7', '.', '.', '.', '.'],
    ['6', '.', '.', '1', '9', '5', '.', '.', '.'],
    ['.', '9', '8', '.', '.', '.', '.', '6', '.'],
    ['8', '.', '.', '.', '6', '.', '.', '.', '3'],
    ['4', '.', '.', '8', '.', '3', '.', '.', '1'],
    ['7', '.', '.', '.', '2', '.', '.', '.', '6'],
    ['.', '6', '.', '.', '.', '.', '2', '8', '.'],
    ['.', '.', '.', '4', '1', '9', '.', '.', '5'],
    ['.', '.', '.', '.', '8', '.', '.', '7', '9'],
];
expect(solveSudoku(sudoku), true, 'sudoku solvable');

console.log('== word search ==');
const board = [['A', 'B', 'C', 'E'], ['S', 'F', 'C', 'S'], ['A', 'D', 'E', 'E']];
expect(wordSearch(board, 'ABCCED'), true, 'word ABCCED');
expect(wordSearch(board, 'ABCB'), false, 'word ABCB (no reuse)');

console.log('');
console.log(allPass ? 'ALL TESTS PASSED' : 'SOME TESTS FAILED');
process.exit(allPass ? 0 : 1);
