"""Recursion & Backtracking — complete interview implementation (Python).

Run:  python3 backtracking/backtracking.py
"""


# ---------------------------------------------------------------------------
# Core recursion patterns
# ---------------------------------------------------------------------------

def factorial(n):
    """Classic recursion: base case + recursive step."""
    if n <= 1:
        return 1
    return n * factorial(n - 1)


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


# ---------------------------------------------------------------------------
# Backtracking patterns (subset / permutation / combination)
# ---------------------------------------------------------------------------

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


# ---------------------------------------------------------------------------
# Tests
# ---------------------------------------------------------------------------

def expect(actual, expected, name):
    ok = actual == expected
    print(f"  [{'PASS' if ok else 'FAIL'}] {name}: got {actual}, expected {expected}")
    return ok


def main():
    all_pass = True

    print("== recursion basics ==")
    all_pass &= expect(factorial(5), 120, "factorial 5")
    all_pass &= expect(factorial(0), 1, "factorial 0")
    all_pass &= expect(fibonacci(10), 55, "fibonacci 10")

    print("== subsets ==")
    all_pass &= expect(sorted(subsets([1, 2, 3])),
                       [[], [1], [1, 2], [1, 2, 3], [1, 3], [2], [2, 3], [3]],
                       "subsets of [1,2,3]")

    print("== permutations ==")
    perms = sorted(permutations([1, 2, 3]))
    all_pass &= expect(perms,
                       [[1, 2, 3], [1, 3, 2], [2, 1, 3], [2, 3, 1], [3, 1, 2], [3, 2, 1]],
                       "permutations of [1,2,3]")

    print("== combinations ==")
    all_pass &= expect(sorted(combine(4, 2)),
                       [[1, 2], [1, 3], [1, 4], [2, 3], [2, 4], [3, 4]],
                       "combinations 4 choose 2")

    print("== letter combinations ==")
    all_pass &= expect(sorted(letter_combinations("23")),
                       ["ad", "ae", "af", "bd", "be", "bf", "cd", "ce", "cf"],
                       "phone digits 23")

    print("== generate parentheses ==")
    all_pass &= expect(sorted(generate_parentheses(3)),
                       ["((()))", "(()())", "(())()", "()(())", "()()()"],
                       "parentheses for n=3")

    print("== combination sum ==")
    all_pass &= expect(sorted(map(sorted, combination_sum([2, 3, 6, 7], 7))),
                       [[2, 2, 3], [7]], "combination sum 7")

    print("== N-Queens ==")
    queens = solve_n_queens(4)
    all_pass &= expect(len(queens), 2, "4-queens has 2 solutions")
    all_pass &= expect(queens[0], ['.Q..', '...Q', 'Q...', '..Q.'], "first 4-queens board")

    print("== sudoku ==")
    sudoku = [
        ['5', '3', '.', '.', '7', '.', '.', '.', '.'],
        ['6', '.', '.', '1', '9', '5', '.', '.', '.'],
        ['.', '9', '8', '.', '.', '.', '.', '6', '.'],
        ['8', '.', '.', '.', '6', '.', '.', '.', '3'],
        ['4', '.', '.', '8', '.', '3', '.', '.', '1'],
        ['7', '.', '.', '.', '2', '.', '.', '.', '6'],
        ['.', '6', '.', '.', '.', '.', '2', '8', '.'],
        ['.', '.', '.', '4', '1', '9', '.', '.', '5'],
        ['.', '.', '.', '.', '8', '.', '.', '7', '9'],
    ]
    all_pass &= expect(solve_sudoku(sudoku), True, "sudoku solvable")
    all_pass &= expect(sudoku[0][0], '5', "sudoku cell kept")

    print("== word search ==")
    board = [list("ABCE"), list("SFCS"), list("ADEE")]
    all_pass &= expect(word_search(board, "ABCCED"), True, "word ABCCED")
    all_pass &= expect(word_search(board, "ABCB"), False, "word ABCB (no reuse)")

    print()
    print("ALL TESTS PASSED" if all_pass else "SOME TESTS FAILED")
    return 0 if all_pass else 1


if __name__ == "__main__":
    raise SystemExit(main())
