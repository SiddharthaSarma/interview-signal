/**
 * Dynamic Programming - Complete C++ Implementations for Interview Prep
 * Compile: g++ -std=c++17 -o dp dp_implementations.cpp
 * Run: ./dp
 */

#include <iostream>
#include <vector>
#include <string>
#include <algorithm>
#include <climits>
using namespace std;

// ============================================================
// FIBONACCI
// ============================================================

int fibMemoHelper(int n, vector<int>& memo) {
    if (memo[n] != -1) return memo[n];
    if (n <= 1) return n;
    memo[n] = fibMemoHelper(n - 1, memo) + fibMemoHelper(n - 2, memo);
    return memo[n];
}

int fibMemo(int n) {
    vector<int> memo(n + 1, -1);
    return fibMemoHelper(n, memo);
}

int fibTab(int n) {
    if (n <= 1) return n;
    vector<int> dp(n + 1);
    dp[0] = 0; dp[1] = 1;
    for (int i = 2; i <= n; i++) dp[i] = dp[i - 1] + dp[i - 2];
    return dp[n];
}

int fibOptimized(int n) {
    if (n <= 1) return n;
    int prev2 = 0, prev1 = 1, curr;
    for (int i = 2; i <= n; i++) {
        curr = prev1 + prev2;
        prev2 = prev1;
        prev1 = curr;
    }
    return prev1;
}

// ============================================================
// 1D DP PROBLEMS
// ============================================================

int climbStairs(int n) {
    if (n <= 2) return n;
    int prev2 = 1, prev1 = 2;
    for (int i = 3; i <= n; i++) {
        int curr = prev1 + prev2;
        prev2 = prev1;
        prev1 = curr;
    }
    return prev1;
}

int rob(vector<int>& nums) {
    if (nums.empty()) return 0;
    if (nums.size() == 1) return nums[0];
    int prev2 = nums[0];
    int prev1 = max(nums[0], nums[1]);
    for (int i = 2; i < nums.size(); i++) {
        int curr = max(prev1, prev2 + nums[i]);
        prev2 = prev1;
        prev1 = curr;
    }
    return prev1;
}

int coinChange(vector<int>& coins, int amount) {
    vector<int> dp(amount + 1, amount + 1);
    dp[0] = 0;
    for (int i = 1; i <= amount; i++)
        for (int coin : coins)
            if (coin <= i)
                dp[i] = min(dp[i], dp[i - coin] + 1);
    return dp[amount] > amount ? -1 : dp[amount];
}

int lengthOfLIS(vector<int>& nums) {
    if (nums.empty()) return 0;
    vector<int> dp(nums.size(), 1);
    int maxLen = 1;
    for (int i = 0; i < nums.size(); i++) {
        for (int j = 0; j < i; j++)
            if (nums[j] < nums[i])
                dp[i] = max(dp[i], dp[j] + 1);
        maxLen = max(maxLen, dp[i]);
    }
    return maxLen;
}

// ============================================================
// 2D DP PROBLEMS
// ============================================================

int uniquePaths(int m, int n) {
    vector<vector<int>> dp(m, vector<int>(n, 1));
    for (int i = 1; i < m; i++)
        for (int j = 1; j < n; j++)
            dp[i][j] = dp[i - 1][j] + dp[i][j - 1];
    return dp[m - 1][n - 1];
}

int longestCommonSubsequence(string text1, string text2) {
    int m = text1.size(), n = text2.size();
    vector<vector<int>> dp(m + 1, vector<int>(n + 1, 0));
    for (int i = 1; i <= m; i++) {
        for (int j = 1; j <= n; j++) {
            if (text1[i - 1] == text2[j - 1])
                dp[i][j] = dp[i - 1][j - 1] + 1;
            else
                dp[i][j] = max(dp[i - 1][j], dp[i][j - 1]);
        }
    }
    return dp[m][n];
}

int minDistance(string word1, string word2) {
    int m = word1.size(), n = word2.size();
    vector<vector<int>> dp(m + 1, vector<int>(n + 1));
    for (int i = 0; i <= m; i++) dp[i][0] = i;
    for (int j = 0; j <= n; j++) dp[0][j] = j;
    for (int i = 1; i <= m; i++) {
        for (int j = 1; j <= n; j++) {
            if (word1[i - 1] == word2[j - 1])
                dp[i][j] = dp[i - 1][j - 1];
            else
                dp[i][j] = 1 + min({dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]});
        }
    }
    return dp[m][n];
}

// ============================================================
// KNAPSACK VARIATIONS
// ============================================================

int knapsack01(vector<int>& weights, vector<int>& values, int capacity) {
    int n = weights.size();
    vector<vector<int>> dp(n + 1, vector<int>(capacity + 1, 0));
    for (int i = 1; i <= n; i++) {
        for (int w = 1; w <= capacity; w++) {
            dp[i][w] = dp[i - 1][w];
            if (weights[i - 1] <= w)
                dp[i][w] = max(dp[i][w], dp[i - 1][w - weights[i - 1]] + values[i - 1]);
        }
    }
    return dp[n][capacity];
}

int knapsack01Optimized(vector<int>& weights, vector<int>& values, int capacity) {
    vector<int> dp(capacity + 1, 0);
    for (int i = 0; i < weights.size(); i++)
        for (int w = capacity; w >= weights[i]; w--)
            dp[w] = max(dp[w], dp[w - weights[i]] + values[i]);
    return dp[capacity];
}

int knapsackUnbounded(vector<int>& weights, vector<int>& values, int capacity) {
    vector<int> dp(capacity + 1, 0);
    for (int w = 1; w <= capacity; w++)
        for (int i = 0; i < weights.size(); i++)
            if (weights[i] <= w)
                dp[w] = max(dp[w], dp[w - weights[i]] + values[i]);
    return dp[capacity];
}

// ============================================================
// COMMON PATTERNS
// ============================================================

int minCostClimbingStairs(vector<int>& cost) {
    int n = cost.size();
    int prev2 = cost[0], prev1 = cost[1];
    for (int i = 2; i < n; i++) {
        int curr = min(prev1, prev2) + cost[i];
        prev2 = prev1;
        prev1 = curr;
    }
    return min(prev1, prev2);
}

int minPathSum(vector<vector<int>>& grid) {
    int m = grid.size(), n = grid[0].size();
    vector<vector<int>> dp(m, vector<int>(n));
    dp[0][0] = grid[0][0];
    for (int i = 1; i < m; i++) dp[i][0] = dp[i - 1][0] + grid[i][0];
    for (int j = 1; j < n; j++) dp[0][j] = dp[0][j - 1] + grid[0][j];
    for (int i = 1; i < m; i++)
        for (int j = 1; j < n; j++)
            dp[i][j] = min(dp[i - 1][j], dp[i][j - 1]) + grid[i][j];
    return dp[m - 1][n - 1];
}

string longestPalindromicSubstring(string s) {
    int n = s.size();
    if (n <= 1) return s;
    vector<vector<bool>> dp(n, vector<bool>(n, false));
    int start = 0, maxLen = 1;
    for (int i = 0; i < n; i++) dp[i][i] = true;
    for (int len = 2; len <= n; len++) {
        for (int i = 0; i <= n - len; i++) {
            int j = i + len - 1;
            if (s[i] == s[j] && (len == 2 || dp[i + 1][j - 1])) {
                dp[i][j] = true;
                if (len > maxLen) { start = i; maxLen = len; }
            }
        }
    }
    return s.substr(start, maxLen);
}

// ============================================================
// EXAMPLES & TESTS
// ============================================================

void print(const string& label, int val) {
    cout << label << " = " << val << endl;
}

void printStr(const string& label, const string& val) {
    cout << label << " = " << val << endl;
}

void runExamples() {
    cout << string(50, '=') << "\nFIBONACCI\n" << string(50, '=') << endl;
    print("\nfibMemo(10)", fibMemo(10));
    print("fibTab(10)", fibTab(10));
    print("fibOptimized(10)", fibOptimized(10));

    cout << "\n" << string(50, '=') << "\n1D DP PROBLEMS\n" << string(50, '=') << endl;
    print("\nclimbStairs(5)", climbStairs(5));
    vector<int> nums = {2, 7, 9, 3, 1};
    print("rob([2,7,9,3,1])", rob(nums));
    vector<int> coins = {1, 5, 10, 25};
    print("coinChange([1,5,10,25], 11)", coinChange(coins, 11));
    vector<int> lisNums = {10, 9, 2, 5, 3, 7, 101, 18};
    print("lengthOfLIS([10,9,2,5,3,7,101,18])", lengthOfLIS(lisNums));

    cout << "\n" << string(50, '=') << "\n2D DP PROBLEMS\n" << string(50, '=') << endl;
    print("\nuniquePaths(3, 7)", uniquePaths(3, 7));
    print("longestCommonSubsequence('abcde', 'ace')", longestCommonSubsequence("abcde", "ace"));
    print("minDistance('horse', 'ros')", minDistance("horse", "ros"));

    cout << "\n" << string(50, '=') << "\nKNAPSACK\n" << string(50, '=') << endl;
    vector<int> wt = {1, 2, 3}, val = {6, 10, 12};
    print("\nknapsack01([1,2,3], [6,10,12], 5)", knapsack01(wt, val, 5));
    print("knapsack01Optimized([1,2,3], [6,10,12], 5)", knapsack01Optimized(wt, val, 5));
    print("knapsackUnbounded([1,2,3], [6,10,12], 5)", knapsackUnbounded(wt, val, 5));

    cout << "\n" << string(50, '=') << "\nCOMMON PATTERNS\n" << string(50, '=') << endl;
    vector<int> cost = {10, 15, 20};
    print("\nminCostClimbingStairs([10,15,20])", minCostClimbingStairs(cost));
    vector<vector<int>> grid = {{1, 3, 1}, {1, 5, 1}, {4, 2, 1}};
    print("minPathSum([[1,3,1],[1,5,1],[4,2,1]])", minPathSum(grid));
    printStr("longestPalindromicSubstring('babad')", longestPalindromicSubstring("babad"));
}

int main() {
    runExamples();
    return 0;
}
