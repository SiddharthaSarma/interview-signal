// Recursion & Backtracking — complete interview implementation (C++17).
//
// Compile:  g++ -std=c++17 -Wall -Wextra -o backtracking backtracking/backtracking.cpp
// Run:      ./backtracking

#include <iostream>
#include <string>
#include <vector>
#include <set>
#include <algorithm>

using namespace std;

// ---------------------------------------------------------------------------
// Core recursion patterns
// ---------------------------------------------------------------------------

long long factorial(int n) {
    if (n <= 1) return 1;
    return n * factorial(n - 1);
}

long long fibonacci(int n) {
    static vector<long long> memo(1000, -1);
    if (n <= 1) return n;
    if (memo[n] == -1) memo[n] = fibonacci(n - 1) + fibonacci(n - 2);
    return memo[n];
}

// ---------------------------------------------------------------------------
// Backtracking patterns
// ---------------------------------------------------------------------------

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

void expectStrVec(const vector<string>& actual, const vector<string>& expected, const string& name) {
    bool ok = actual == expected;
    if (!ok) allPass = 0;
    cout << "  [" << (ok ? "PASS" : "FAIL") << "] " << name << ": got [";
    for (size_t i = 0; i < actual.size(); i++) cout << (i ? ", " : "") << actual[i];
    cout << "], expected [";
    for (size_t i = 0; i < expected.size(); i++) cout << (i ? ", " : "") << expected[i];
    cout << "]\n";
}

int main() {
    cout << "== recursion basics ==\n";
    expectInt((int)factorial(5), 120, "factorial 5");
    expectInt((int)factorial(0), 1, "factorial 0");
    expectInt((int)fibonacci(10), 55, "fibonacci 10");

    cout << "== subsets ==\n";
    auto subs = subsets({1, 2, 3});
    sort(subs.begin(), subs.end());
    expectInt((int)subs.size(), 8, "subsets of [1,2,3] has 8");

    cout << "== permutations ==\n";
    auto perms = permutations({1, 2, 3});
    sort(perms.begin(), perms.end());
    expectInt((int)perms.size(), 6, "permutations of [1,2,3] has 6");

    cout << "== combinations ==\n";
    auto combs = combine(4, 2);
    sort(combs.begin(), combs.end());
    expectInt((int)combs.size(), 6, "combinations 4 choose 2 has 6");

    cout << "== letter combinations ==\n";
    auto letters = letterCombinations("23");
    sort(letters.begin(), letters.end());
    expectStrVec(letters, {"ad", "ae", "af", "bd", "be", "bf", "cd", "ce", "cf"},
                 "phone digits 23");

    cout << "== generate parentheses ==\n";
    auto parens = generateParentheses(3);
    sort(parens.begin(), parens.end());
    expectStrVec(parens, {"((()))", "(()())", "(())()", "()(())", "()()()"},
                 "parentheses for n=3");

    cout << "== combination sum ==\n";
    auto sums = combinationSum({2, 3, 6, 7}, 7);
    for (auto& s : sums) sort(s.begin(), s.end());
    sort(sums.begin(), sums.end());
    expectInt((int)sums.size(), 2, "combination sum 7 has 2");
    expectBool(sums[0] == vector<int>({2, 2, 3}), true, "first is [2,2,3]");

    cout << "== N-Queens ==\n";
    auto queens = solveNQueens(4);
    expectInt((int)queens.size(), 2, "4-queens has 2 solutions");
    expectStrVec(queens[0], {".Q..", "...Q", "Q...", "..Q."}, "first 4-queens board");

    cout << "== sudoku ==\n";
    vector<vector<char>> sudoku = {
        {'5', '3', '.', '.', '7', '.', '.', '.', '.'},
        {'6', '.', '.', '1', '9', '5', '.', '.', '.'},
        {'.', '9', '8', '.', '.', '.', '.', '6', '.'},
        {'8', '.', '.', '.', '6', '.', '.', '.', '3'},
        {'4', '.', '.', '8', '.', '3', '.', '.', '1'},
        {'7', '.', '.', '.', '2', '.', '.', '.', '6'},
        {'.', '6', '.', '.', '.', '.', '2', '8', '.'},
        {'.', '.', '.', '4', '1', '9', '.', '.', '5'},
        {'.', '.', '.', '.', '8', '.', '.', '7', '9'},
    };
    expectBool(solveSudoku(sudoku), true, "sudoku solvable");

    cout << "== word search ==\n";
    vector<vector<char>> board = {
        {'A', 'B', 'C', 'E'}, {'S', 'F', 'C', 'S'}, {'A', 'D', 'E', 'E'}
    };
    expectBool(wordSearch(board, "ABCCED"), true, "word ABCCED");
    expectBool(wordSearch(board, "ABCB"), false, "word ABCB (no reuse)");

    cout << "\n" << (allPass ? "ALL TESTS PASSED" : "SOME TESTS FAILED") << "\n";
    return allPass ? 0 : 1;
}
