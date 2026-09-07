# Recursion & Backtracking — Complete Interview Guide

## Table of Contents
1. [What is Recursion?](#what-is-recursion)
2. [The Recursion Recipe](#the-recursion-recipe)
3. [What is Backtracking?](#what-is-backtracking)
4. [The Backtracking Template](#the-backtracking-template)
5. [The Subset / Permutation / Combination Family](#the-subset--permutation--combination-family)
6. [Common Patterns & Problems](#common-patterns--problems)
7. [Time & Space Complexity](#time--space-complexity)
8. [Quick Reference](#quick-reference)
9. [Interview Q&A](#interview-q--a)
10. [Implementations](#implementations)

---

## What is Recursion?

**Recursion** is a function that calls itself, solving a problem by solving **smaller instances of the same problem**. Every recursive solution has two parts:

1. **Base case** — the smallest input, answered directly (no recursion).
2. **Recursive step** — reduce the problem toward the base case, then combine.

```mermaid
flowchart TD
    A["factorial(5)"] --> B["5 × factorial(4)"]
    B --> C["4 × factorial(3)"]
    C --> D["3 × factorial(2)"]
    D --> E["2 × factorial(1)"]
    E --> F["1"]
    F -. "unwind" .-> D
    D -. "returns 2" .-> C
    C -. "returns 6" .-> B
    B -. "returns 24" .-> A
```

**Why it matters in interviews:**
- The *natural* way to think about trees, graphs, divide-and-conquer, and combinatorics
- Many problems are **10-20 lines** recursively vs. 50+ with explicit stacks
- **Backtracking** (permutations, subsets, N-Queens, Sudoku) is pure recursion with undo

### Recursion vs iteration

| Aspect | Recursion | Iteration |
|--------|-----------|-----------|
| Readability | Matches the problem's structure | Can be convoluted (explicit stack) |
| State | Implicit (call stack holds state) | Explicit variables |
| Risk | **Stack overflow** on deep recursion | None |
| Space | O(depth) call stack | O(1) possible |
| Best for | Trees, backtracking, divide-conquer | Hot loops, tight space budgets |

> Every recursion can be rewritten iteratively with an explicit stack — that's a common interview follow-up ("convert DFS to iterative").

---

## The Recursion Recipe

**Python**
```python
def factorial(n):
    """Classic recursion: base case + recursive step."""
    if n <= 1:
        return 1
    return n * factorial(n - 1)
```

**C++**
```cpp
long long factorial(int n) {
    if (n <= 1) return 1;
    return n * factorial(n - 1);
}
```

**TypeScript**
```typescript
function factorial(n: number): number {
    if (n <= 1) return 1;
    return n * factorial(n - 1);
}
```

### Memoization — stop recomputing

Naive Fibonacci is O(2ⁿ) because it recomputes the same subproblems. **Memoization** caches results — O(n).

```mermaid
flowchart TD
    A["fib(5)"] --> B["fib(4)"]
    A --> C["fib(3)"]
    B --> D["fib(3) ★ cached"]
    B --> E["fib(2)"]
    D --> F["fib(2) ★ cached"]
    D --> G["fib(1)"]
    C --> H["fib(2) ★ cached"]
    C --> I["fib(1)"]
```

**Python**
```python
def fibonacci(n):
    """Fibonacci with memoization (top-down DP)."""
    memo = {}

    def fib(k):
        if k <= 1:
            return k
        if k not in memo:
            memo[k] = fib(k - 1) + fib(k - 2)
        return memo[k]

    return fib(n)
```

**C++**
```cpp
long long fibonacci(int n) {
    static vector<long long> memo(1000, -1);
    if (n <= 1) return n;
    if (memo[n] == -1) memo[n] = fibonacci(n - 1) + fibonacci(n - 2);
    return memo[n];
}
```

**TypeScript**
```typescript
function fibonacci(n: number): number {
    const memo = new Map<number, number>();
    const fib = (k: number): number => {
        if (k <= 1) return k;
        if (!memo.has(k)) memo.set(k, fib(k - 1) + fib(k - 2));
        return memo.get(k)!;
    };
    return fib(n);
}
```

**Memoization is top-down dynamic programming** — this guide's Fibonacci is the bridge between plain recursion and the DP section.

---

## What is Backtracking?

**Backtracking** is recursion with **undo**: build a candidate incrementally, and when a choice leads nowhere, *undo it and try the next option*.

```mermaid
flowchart TD
    A(("start")) --> B(("choose 1"))
    A --> C(("choose 2"))
    A --> D(("choose 3"))
    B --> E(("choose 2 ✓"))
    B --> F(("choose 3 ✗ dead end → backtrack"))
    C --> G(("choose 1 ✓"))
    C --> H(("choose 3 ✗ dead end → backtrack"))
    D --> I(("choose 1 ✓"))
    D --> J(("choose 2 ✓"))
    F -. "undo, try next" .-> C
    H -. "undo, try next" .-> D
```

**The three pillars:**

1. **Choose** — extend the current candidate
2. **Explore** — recurse with the choice made
3. **Unchoose** — undo the choice so the next branch starts clean (this is the "back" in backtracking)

---

## The Backtracking Template

**Python**
```python
def backtrack(state, choices):
    if is_solution(state):
        record(state)
        return
    for choice in choices:
        if is_valid(choice):
            make_choice(state, choice)
            backtrack(state, next_choices)
            undo_choice(state, choice)   # ← the backtrack
```

**C++**
```cpp
void backtrack(State& state, ...) {
    if (isSolution(state)) { record(state); return; }
    for (auto& choice : choices) {
        if (isValid(choice)) {
            makeChoice(state, choice);
            backtrack(state, ...);
            undoChoice(state, choice);   // ← the backtrack
        }
    }
}
```

**TypeScript**
```typescript
function backtrack(state: State, ...): void {
    if (isSolution(state)) { record(state); return; }
    for (const choice of choices) {
        if (isValid(choice)) {
            makeChoice(state, choice);
            backtrack(state, ...);
            undoChoice(state, choice);   // ← the backtrack
        }
    }
}
```

**The critical detail:** `path.pop()` after the recursive call. Forget the undo and every branch pollutes the next — the single most common backtracking bug.

---

## The Subset / Permutation / Combination Family

Three problems, one shape. The difference is only **which "next choices" you allow**:

| Problem | Next choices | Result count for n=3 |
|---------|-------------|----------------------|
| Subsets (LC 78) | only elements **after** the current index | 2ⁿ = 8 |
| Permutations (LC 46) | any element **not yet used** | n! = 6 |
| Combinations (LC 77) | only elements **after** current, exactly k | C(n,k) = 3 for k=2... wait, C(3,2)=3 |

**Python — subsets**
```python
def subsets(nums):
    """LC 78 — all subsets. At each element: take it or skip it."""
    result = []
    n = len(nums)

    def backtrack(start, path):
        result.append(path[:])           # every prefix is a subset
        for i in range(start, n):
            path.append(nums[i])
            backtrack(i + 1, path)       # next element must come after i
            path.pop()                   # undo the choice

    backtrack(0, [])
    return result
```

**C++ — subsets**
```cpp
void subsetsHelper(const vector<int>& nums, int start, vector<int>& path,
                   vector<vector<int>>& result) {
    result.push_back(path);              // every prefix is a subset
    for (int i = start; i < (int)nums.size(); i++) {
        path.push_back(nums[i]);
        subsetsHelper(nums, i + 1, path, result);
        path.pop_back();                 // undo the choice
    }
}

vector<vector<int>> subsets(const vector<int>& nums) {
    vector<vector<int>> result;
    vector<int> path;
    subsetsHelper(nums, 0, path, result);
    return result;
}
```

**TypeScript — subsets**
```typescript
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
```

**Python — permutations** (swap-based, no `used` set needed)
```python
def permutations(nums):
    """LC 46 — all permutations. Swap-based backtracking."""
    result = []
    n = len(nums)

    def backtrack(first):
        if first == n:
            result.append(nums[:])
            return
        for i in range(first, n):
            nums[first], nums[i] = nums[i], nums[first]  # choose
            backtrack(first + 1)
            nums[first], nums[i] = nums[i], nums[first]  # undo

    backtrack(0)
    return result
```

**C++ — permutations**
```cpp
void permutationsHelper(vector<int>& nums, int first, vector<vector<int>>& result) {
    if (first == (int)nums.size()) {
        result.push_back(nums);
        return;
    }
    for (int i = first; i < (int)nums.size(); i++) {
        swap(nums[first], nums[i]);      // choose
        permutationsHelper(nums, first + 1, result);
        swap(nums[first], nums[i]);      // undo
    }
}

vector<vector<int>> permutations(vector<int> nums) {
    vector<vector<int>> result;
    permutationsHelper(nums, 0, result);
    return result;
}
```

**TypeScript — permutations**
```typescript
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
```

**Python — combinations**
```python
def combine(n, k):
    """LC 77 — all combinations of k numbers from 1..n."""
    result = []

    def backtrack(start, path):
        if len(path) == k:
            result.append(path[:])
            return
        for i in range(start, n + 1):
            path.append(i)
            backtrack(i + 1, path)
            path.pop()

    backtrack(1, [])
    return result
```

**C++ — combinations**
```cpp
void combineHelper(int start, int n, int k, vector<int>& path, vector<vector<int>>& result) {
    if ((int)path.size() == k) {
        result.push_back(path);
        return;
    }
    for (int i = start; i <= n; i++) {
        path.push_back(i);
        combineHelper(i + 1, n, k, path, result);
        path.pop_back();
    }
}

vector<vector<int>> combine(int n, int k) {
    vector<vector<int>> result;
    vector<int> path;
    combineHelper(1, n, k, path, result);
    return result;
}
```

**TypeScript — combinations**
```typescript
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
```

### The family tree

| Pattern | `backtrack(start, ...)` call | Duplicate avoidance |
|---------|----------------------------|---------------------|
| Subsets | `start` = current index + 1 | Only forward indices |
| Permutations | `first` = current depth | Swap + depth limit |
| Combinations | `start` = current + 1, stop at length k | Only forward + size cap |
| Combination Sum (39) | **reuse**: `backtrack(i, ...)` not `i+1` | Non-decreasing indices |

---

## Common Patterns & Problems

### Pattern 1: Letter Combinations of a Phone Number — LC 17

A **cartesian product** — pick one letter per digit. The branch factor is the digit's letter count.

**Python**
```python
def letter_combinations(digits):
    """LC 17 — phone number letter combinations."""
    if not digits:
        return []
    mapping = {
        '2': 'abc', '3': 'def', '4': 'ghi', '5': 'jkl',
        '6': 'mno', '7': 'pqrs', '8': 'tuv', '9': 'wxyz',
    }
    result = []

    def backtrack(i, path):
        if i == len(digits):
            result.append(''.join(path))
            return
        for ch in mapping[digits[i]]:
            path.append(ch)
            backtrack(i + 1, path)
            path.pop()

    backtrack(0, [])
    return result
```

**C++**
```cpp
void letterCombinationsHelper(const string& digits, int i, const vector<string>& mapping,
                              string& path, vector<string>& result) {
    if (i == (int)digits.size()) {
        result.push_back(path);
        return;
    }
    for (char ch : mapping[digits[i] - '2']) {
        path.push_back(ch);
        letterCombinationsHelper(digits, i + 1, mapping, path, result);
        path.pop_back();
    }
}

vector<string> letterCombinations(const string& digits) {
    if (digits.empty()) return {};
    vector<string> mapping = {"abc", "def", "ghi", "jkl", "mno", "pqrs", "tuv", "wxyz"};
    vector<string> result;
    string path;
    letterCombinationsHelper(digits, 0, mapping, path, result);
    return result;
}
```

**TypeScript**
```typescript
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
```

### Pattern 2: Generate Parentheses — LC 22

Two counters: you may add `(` if you haven't used all n; you may add `)` only if it would close an open one. The constraint *prunes* invalid branches — a backtracking hallmark.

**Python**
```python
def generate_parentheses(n):
    """LC 22 — all valid parentheses strings with n pairs."""
    result = []

    def backtrack(open_count, close_count, path):
        if open_count == n and close_count == n:
            result.append(''.join(path))
            return
        if open_count < n:
            path.append('(')
            backtrack(open_count + 1, close_count, path)
            path.pop()
        if close_count < open_count:
            path.append(')')
            backtrack(open_count, close_count + 1, path)
            path.pop()

    backtrack(0, 0, [])
    return result
```

**C++**
```cpp
void generateParenthesesHelper(int openCount, int closeCount, int n,
                               string& path, vector<string>& result) {
    if (openCount == n && closeCount == n) {
        result.push_back(path);
        return;
    }
    if (openCount < n) {
        path.push_back('(');
        generateParenthesesHelper(openCount + 1, closeCount, n, path, result);
        path.pop_back();
    }
    if (closeCount < openCount) {
        path.push_back(')');
        generateParenthesesHelper(openCount, closeCount + 1, n, path, result);
        path.pop_back();
    }
}

vector<string> generateParentheses(int n) {
    vector<string> result;
    string path;
    generateParenthesesHelper(0, 0, n, path, result);
    return result;
}
```

**TypeScript**
```typescript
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
```

### Pattern 3: Combination Sum — LC 39

Unlimited reuse of candidates — the recursive call passes **`i` (same index), not `i+1`**. Non-decreasing indices prevent duplicate combinations.

**Python**
```python
def combination_sum(candidates, target):
    """LC 39 — combinations that sum to target, unlimited reuse."""
    result = []

    def backtrack(start, remaining, path):
        if remaining == 0:
            result.append(path[:])
            return
        if remaining < 0:
            return
        for i in range(start, len(candidates)):
            path.append(candidates[i])
            backtrack(i, remaining - candidates[i], path)  # reuse i
            path.pop()

    backtrack(0, target, [])
    return result
```

**C++**
```cpp
void combinationSumHelper(const vector<int>& candidates, int start, int remaining,
                          vector<int>& path, vector<vector<int>>& result) {
    if (remaining == 0) {
        result.push_back(path);
        return;
    }
    if (remaining < 0) return;
    for (int i = start; i < (int)candidates.size(); i++) {
        path.push_back(candidates[i]);
        combinationSumHelper(candidates, i, remaining - candidates[i], path, result);  // reuse i
        path.pop_back();
    }
}

vector<vector<int>> combinationSum(const vector<int>& candidates, int target) {
    vector<vector<int>> result;
    vector<int> path;
    combinationSumHelper(candidates, 0, target, path, result);
    return result;
}
```

**TypeScript**
```typescript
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
```

### Pattern 4: N-Queens — LC 51

Place one queen per row; the `is_safe` check (same column, both diagonals) **prunes** invalid placements. The board is the state; the column sets are the undo bookkeeping.

**Python**
```python
def solve_n_queens(n):
    """LC 51 — all N-Queens boards. Returns list of boards (list of strings)."""
    result = []
    cols = set()
    diag1 = set()   # r + c
    diag2 = set()   # r - c
    board = [['.'] * n for _ in range(n)]

    def backtrack(row):
        if row == n:
            result.append([''.join(r) for r in board])
            return
        for col in range(n):
            if col in cols or (row + col) in diag1 or (row - col) in diag2:
                continue
            cols.add(col)
            diag1.add(row + col)
            diag2.add(row - col)
            board[row][col] = 'Q'
            backtrack(row + 1)
            board[row][col] = '.'
            cols.remove(col)
            diag1.remove(row + col)
            diag2.remove(row - col)

    backtrack(0)
    return result
```

**C++**
```cpp
bool isSafe(const vector<string>& board, int row, int col, int n) {
    for (int i = 0; i < row; i++)
        if (board[i][col] == 'Q') return false;
    for (int i = row - 1, j = col - 1; i >= 0 && j >= 0; i--, j--)
        if (board[i][j] == 'Q') return false;
    for (int i = row - 1, j = col + 1; i >= 0 && j < n; i--, j++)
        if (board[i][j] == 'Q') return false;
    return true;
}

void solveNQueensHelper(vector<string>& board, int row, int n, vector<vector<string>>& result) {
    if (row == n) {
        result.push_back(board);
        return;
    }
    for (int col = 0; col < n; col++) {
        if (!isSafe(board, row, col, n)) continue;
        board[row][col] = 'Q';
        solveNQueensHelper(board, row + 1, n, result);
        board[row][col] = '.';
    }
}

vector<vector<string>> solveNQueens(int n) {
    vector<vector<string>> result;
    vector<string> board(n, string(n, '.'));
    solveNQueensHelper(board, 0, n, result);
    return result;
}
```

**TypeScript**
```typescript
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
```

### Pattern 5: Sudoku Solver — LC 37

Find the **first empty cell**, try every digit that's valid, recurse. On failure, undo and try the next digit. The "return True on success" propagation makes this *search* rather than *enumerate*.

**Python**
```python
def solve_sudoku(board):
    """LC 37 — solve in place. Returns True if solvable."""
    n = 9

    def is_valid(r, c, ch):
        for i in range(n):
            if board[r][i] == ch or board[i][c] == ch:
                return False
        box_r, box_c = (r // 3) * 3, (c // 3) * 3
        for i in range(box_r, box_r + 3):
            for j in range(box_c, box_c + 3):
                if board[i][j] == ch:
                    return False
        return True

    def backtrack():
        for r in range(n):
            for c in range(n):
                if board[r][c] == '.':
                    for ch in '123456789':
                        if is_valid(r, c, ch):
                            board[r][c] = ch
                            if backtrack():
                                return True
                            board[r][c] = '.'
                    return False
        return True

    return backtrack()
```

**C++**
```cpp
bool isValidSudokuCell(const vector<vector<char>>& board, int r, int c, char ch) {
    for (int i = 0; i < 9; i++) {
        if (board[r][i] == ch || board[i][c] == ch) return false;
    }
    int boxR = (r / 3) * 3, boxC = (c / 3) * 3;
    for (int i = boxR; i < boxR + 3; i++)
        for (int j = boxC; j < boxC + 3; j++)
            if (board[i][j] == ch) return false;
    return true;
}

bool solveSudokuHelper(vector<vector<char>>& board) {
    for (int r = 0; r < 9; r++) {
        for (int c = 0; c < 9; c++) {
            if (board[r][c] == '.') {
                for (char ch = '1'; ch <= '9'; ch++) {
                    if (isValidSudokuCell(board, r, c, ch)) {
                        board[r][c] = ch;
                        if (solveSudokuHelper(board)) return true;
                        board[r][c] = '.';
                    }
                }
                return false;
            }
        }
    }
    return true;
}

bool solveSudoku(vector<vector<char>>& board) {
    return solveSudokuHelper(board);
}
```

**TypeScript**
```typescript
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
```

### Pattern 6: Word Search — LC 79

DFS from each cell, marking visited cells with `'#'` (the undo), and restoring after. This is backtracking on a grid — also the foundation for Word Search II (LC 212, see the Tries guide).

**Python**
```python
def word_search(board, word):
    """LC 79 — does the word exist in the grid (4-direction, no reuse)?"""
    rows, cols = len(board), len(board[0])

    def dfs(r, c, i):
        if i == len(word):
            return True
        if not (0 <= r < rows and 0 <= c < cols) or board[r][c] != word[i]:
            return False
        tmp, board[r][c] = board[r][c], '#'
        found = (dfs(r + 1, c, i + 1) or dfs(r - 1, c, i + 1) or
                 dfs(r, c + 1, i + 1) or dfs(r, c - 1, i + 1))
        board[r][c] = tmp
        return found

    for r in range(rows):
        for c in range(cols):
            if dfs(r, c, 0):
                return True
    return False
```

**C++**
```cpp
bool wordSearchDfs(vector<vector<char>>& board, int r, int c, const string& word, int i) {
    if (i == (int)word.size()) return true;
    int rows = board.size(), cols = board[0].size();
    if (r < 0 || r >= rows || c < 0 || c >= cols || board[r][c] != word[i]) return false;
    char tmp = board[r][c];
    board[r][c] = '#';
    bool found = wordSearchDfs(board, r + 1, c, word, i + 1) ||
                 wordSearchDfs(board, r - 1, c, word, i + 1) ||
                 wordSearchDfs(board, r, c + 1, word, i + 1) ||
                 wordSearchDfs(board, r, c - 1, word, i + 1);
    board[r][c] = tmp;
    return found;
}

bool wordSearch(vector<vector<char>>& board, const string& word) {
    int rows = board.size(), cols = board[0].size();
    for (int r = 0; r < rows; r++)
        for (int c = 0; c < cols; c++)
            if (wordSearchDfs(board, r, c, word, 0)) return true;
    return false;
}
```

**TypeScript**
```typescript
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
```

---

## Time & Space Complexity

Let **n** = input size.

| Pattern | Number of states | Time | Space (call stack) |
|---------|-----------------|------|-------------------|
| Subsets | 2ⁿ | O(n · 2ⁿ) | O(n) |
| Permutations | n! | O(n · n!) | O(n) |
| Combinations | C(n, k) | O(k · C(n, k)) | O(k) |
| Letter combinations | ∏ digits | O(4ⁿ · n) | O(n) |
| Generate parentheses | Catalan(n) | O(4ⁿ/√n) | O(n) |
| Combination sum | exponential | O(2^(t/m) · n) | O(target/min) |
| N-Queens | n! | O(n!) worst | O(n) |
| Sudoku | 9^empty | O(9^(empty)) | O(empty) |
| Word search | 4^L | O(rows·cols·4^L) | O(L) |

**Space note:** the result itself is usually the biggest cost (subsets of size n hold 2ⁿ lists). The recursion depth is what the *call stack* costs — O(n) for most of these.

**Backtracking is exponential by nature** — the win is *pruning*. Good `is_valid` checks and early termination (Sudoku's `return True`) turn "enumerate everything" into "explore only promising branches."

---

## Quick Reference

### When to reach for recursion
- **Trees / graphs** — traversals, LCA, diameter, serialization
- **Divide and conquer** — merge sort, quickselect, binary search, Tower of Hanoi
- **DP top-down** — memoized recursion (Fibonacci, knapsack)
- **Mathematical definitions** — factorial, gcd, exponentiation

### When to reach for backtracking
- **"Generate all"** — subsets, permutations, combinations, partitions
- **"Find a configuration"** — N-Queens, Sudoku, word search, maze solving
- **Constraint satisfaction** — fill positions while respecting rules
- **"Does a path exist"** — grid DFS with visited-marking

### Common mistakes
1. **Missing the base case** — infinite recursion → stack overflow
2. **Forgot `path.pop()`** — branches pollute each other; the #1 backtracking bug
3. **Mutating shared state** without undo — the input array, the board, the sets
4. **No pruning** — exploring invalid branches wastes exponential time; validate before recursing
5. **Appending the reference, not a copy** — `result.append(path)` instead of `path[:]` / `[...path]` stores the same mutating list
6. **Wrong "next index"** — `i+1` (no reuse) vs `i` (unlimited reuse) changes the whole problem

### Problems by difficulty

**Easy**: Factorial, Fibonacci, Climbing Stairs (70, memoized)

**Medium**: Subsets (78), Permutations (46), Combinations (77), Letter Combinations (17), Generate Parentheses (22), Combination Sum (39), Word Search (79), Palindromic Substrings (131, partition)

**Hard**: N-Queens (51), Sudoku Solver (37), Word Search II (212), N-Queens II (52), Matchsticks to Square (473), Expression Add Operators (282)

---

## Interview Q&A

**Q1: What is the difference between recursion and backtracking?**
Recursion is the general technique of a function calling itself. Backtracking is recursion **plus undo** — you build a candidate incrementally and *unchoose* when a branch fails, so every branch starts from a clean state. All backtracking is recursive; not all recursion backtracks.

**Q2: Why is the undo (`path.pop()`) so important?**
`path` is **shared mutable state** across all branches. Without the pop, the next iteration appends onto a path that still contains the previous branch's choices — you'd get garbage like `[1,2]` → `[1,2,3]` instead of `[1,3]`. The undo restores the state for the sibling branch.

**Q3: What's the time complexity of generating all subsets?**
2ⁿ subsets, each costing O(n) to copy — O(n · 2ⁿ) total. For permutations it's n! results × O(n) copy = O(n · n!). This is why backtracking problems cap their inputs small (n ≤ 20-ish for subsets).

**Q4: How do you avoid duplicates in combinations/subsets with duplicate inputs?**
Two classic fixes: (1) **sort + skip** — if `nums[i] == nums[i-1]` and `i > start`, skip (LC 90/40); (2) **use a `used` set** for permutations to avoid reusing the same value (LC 47). The exact rule depends on whether duplicates are adjacent after sorting.

**Q5: When would you prefer iteration over recursion?**
Deep recursion risks **stack overflow** (Python's default limit ~1000 frames). For hot loops, iterative code avoids the call-stack cost. But trees/backtracking are *so* much clearer recursively that interviews usually accept recursion — just mention the explicit-stack alternative.

**Q6: How do you convert recursion to iteration?**
Use an explicit stack of frames — each frame holds the arguments and the "next step" position. Preorder DFS is the canonical example: push children in reverse order onto a stack. This is what compilers do with the call stack; doing it by hand trades clarity for control.

**Q7: What is pruning and why does it matter?**
Pruning = skipping branches that can't lead to a valid solution *before* recursing into them. N-Queens prunes columns under attack; Sudoku prunes invalid digits; parentheses prunes `)` when nothing is open. Without pruning you explore the full tree; with it, only the promising part — often the difference between O(n!) and a fast answer.

**Q8: How does memoization turn exponential recursion into polynomial?**
Fibonacci without memo recomputes `fib(3)` twice, `fib(2)` three times — O(2ⁿ). Caching each result means every `fib(k)` is computed once: O(n). The shape of the recursion tree collapses because identical subproblems share one answer. This is exactly top-down DP.

**Q9: Why does Sudoku return a boolean while subsets return a list?**
Different goals: Sudoku searches for **one** valid solution (return True propagates success up the tree, stopping early); subsets **enumerate all** solutions (collect every leaf). If you mixed them up — collecting in Sudoku or early-returning in subsets — you'd get the wrong answer.

**Q10: How do you handle the "no reuse of the same element" rule?**
It depends on the problem: subsets/combinations pass `i + 1` to forbid reuse; combination-sum passes `i` to allow it; permutations swap or track a `used` set. The index you pass to the next recursion *is* the reuse policy — a one-character change with a big behavioral difference.

---

## Implementations

Full implementations available in:
- **Python**: `backtracking/backtracking.py`
- **C++**: `backtracking/backtracking.cpp`
- **TypeScript**: `backtracking/backtracking.ts`

### Running Python
```bash
python3 backtracking/backtracking.py
```

### Running C++
```bash
g++ -std=c++17 -Wall -o backtracking backtracking/backtracking.cpp
./backtracking
```
Note: The C++ file includes all necessary headers (`<iostream>`, `<string>`, `<vector>`, `<set>`, `<algorithm>`).

### Running TypeScript
```bash
npx ts-node backtracking/backtracking.ts
# Or compile first:
tsc --strict backtracking/backtracking.ts
node backtracking.js
```

---

*Last Updated: August 2026*
