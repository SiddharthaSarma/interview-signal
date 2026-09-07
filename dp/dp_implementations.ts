/**
 * Dynamic Programming - Complete TypeScript Implementations for Interview Prep
 * Run: npx ts-node dp_implementations.ts
 * Or: tsc dp_implementations.ts && node dp_implementations.js
 */

// ============================================================
// FIBONACCI
// ============================================================

function fibMemo(n: number, memo: Map<number, number> = new Map()): number {
    if (memo.has(n)) return memo.get(n)!;
    if (n <= 1) return n;
    const result = fibMemo(n - 1, memo) + fibMemo(n - 2, memo);
    memo.set(n, result);
    return result;
}

function fibTab(n: number): number {
    if (n <= 1) return n;
    const dp = Array(n + 1).fill(0);
    dp[1] = 1;
    for (let i = 2; i <= n; i++) dp[i] = dp[i - 1] + dp[i - 2];
    return dp[n];
}

function fibOptimized(n: number): number {
    if (n <= 1) return n;
    let prev2 = 0, prev1 = 1, curr: number;
    for (let i = 2; i <= n; i++) {
        curr = prev1 + prev2;
        prev2 = prev1;
        prev1 = curr;
    }
    return prev1;
}

// ============================================================
// 1D DP PROBLEMS
// ============================================================

function climbStairs(n: number): number {
    if (n <= 2) return n;
    let prev2 = 1, prev1 = 2;
    for (let i = 3; i <= n; i++) {
        const curr = prev1 + prev2;
        prev2 = prev1;
        prev1 = curr;
    }
    return prev1;
}

function rob(nums: number[]): number {
    if (nums.length === 0) return 0;
    if (nums.length === 1) return nums[0];
    let prev2 = nums[0];
    let prev1 = Math.max(nums[0], nums[1]);
    for (let i = 2; i < nums.length; i++) {
        const curr = Math.max(prev1, prev2 + nums[i]);
        prev2 = prev1;
        prev1 = curr;
    }
    return prev1;
}

function coinChange(coins: number[], amount: number): number {
    const dp = Array(amount + 1).fill(Infinity);
    dp[0] = 0;
    for (let i = 1; i <= amount; i++)
        for (const coin of coins)
            if (coin <= i)
                dp[i] = Math.min(dp[i], dp[i - coin] + 1);
    return dp[amount] === Infinity ? -1 : dp[amount];
}

function lengthOfLIS(nums: number[]): number {
    if (nums.length === 0) return 0;
    const dp = Array(nums.length).fill(1);
    let maxLen = 1;
    for (let i = 0; i < nums.length; i++) {
        for (let j = 0; j < i; j++)
            if (nums[j] < nums[i])
                dp[i] = Math.max(dp[i], dp[j] + 1);
        maxLen = Math.max(maxLen, dp[i]);
    }
    return maxLen;
}

// ============================================================
// 2D DP PROBLEMS
// ============================================================

function uniquePaths(m: number, n: number): number {
    const dp = Array.from({ length: m }, () => Array(n).fill(1));
    for (let i = 1; i < m; i++)
        for (let j = 1; j < n; j++)
            dp[i][j] = dp[i - 1][j] + dp[i][j - 1];
    return dp[m - 1][n - 1];
}

function longestCommonSubsequence(text1: string, text2: string): number {
    const m = text1.length, n = text2.length;
    const dp = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
    for (let i = 1; i <= m; i++) {
        for (let j = 1; j <= n; j++) {
            if (text1[i - 1] === text2[j - 1])
                dp[i][j] = dp[i - 1][j - 1] + 1;
            else
                dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1]);
        }
    }
    return dp[m][n];
}

function minDistance(word1: string, word2: string): number {
    const m = word1.length, n = word2.length;
    const dp = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
    for (let i = 0; i <= m; i++) dp[i][0] = i;
    for (let j = 0; j <= n; j++) dp[0][j] = j;
    for (let i = 1; i <= m; i++) {
        for (let j = 1; j <= n; j++) {
            if (word1[i - 1] === word2[j - 1])
                dp[i][j] = dp[i - 1][j - 1];
            else
                dp[i][j] = 1 + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
        }
    }
    return dp[m][n];
}

// ============================================================
// KNAPSACK VARIATIONS
// ============================================================

function knapsack01(weights: number[], values: number[], capacity: number): number {
    const n = weights.length;
    const dp = Array.from({ length: n + 1 }, () => Array(capacity + 1).fill(0));
    for (let i = 1; i <= n; i++) {
        for (let w = 1; w <= capacity; w++) {
            dp[i][w] = dp[i - 1][w];
            if (weights[i - 1] <= w)
                dp[i][w] = Math.max(dp[i][w], dp[i - 1][w - weights[i - 1]] + values[i - 1]);
        }
    }
    return dp[n][capacity];
}

function knapsack01Optimized(weights: number[], values: number[], capacity: number): number {
    const dp = Array(capacity + 1).fill(0);
    for (let i = 0; i < weights.length; i++)
        for (let w = capacity; w >= weights[i]; w--)
            dp[w] = Math.max(dp[w], dp[w - weights[i]] + values[i]);
    return dp[capacity];
}

function knapsackUnbounded(weights: number[], values: number[], capacity: number): number {
    const dp = Array(capacity + 1).fill(0);
    for (let w = 1; w <= capacity; w++)
        for (let i = 0; i < weights.length; i++)
            if (weights[i] <= w)
                dp[w] = Math.max(dp[w], dp[w - weights[i]] + values[i]);
    return dp[capacity];
}

// ============================================================
// COMMON PATTERNS
// ============================================================

function minCostClimbingStairs(cost: number[]): number {
    const n = cost.length;
    let prev2 = cost[0], prev1 = cost[1];
    for (let i = 2; i < n; i++) {
        const curr = Math.min(prev1, prev2) + cost[i];
        prev2 = prev1;
        prev1 = curr;
    }
    return Math.min(prev1, prev2);
}

function minPathSum(grid: number[][]): number {
    const m = grid.length, n = grid[0].length;
    const dp = Array.from({ length: m }, () => Array(n).fill(0));
    dp[0][0] = grid[0][0];
    for (let i = 1; i < m; i++) dp[i][0] = dp[i - 1][0] + grid[i][0];
    for (let j = 1; j < n; j++) dp[0][j] = dp[0][j - 1] + grid[0][j];
    for (let i = 1; i < m; i++)
        for (let j = 1; j < n; j++)
            dp[i][j] = Math.min(dp[i - 1][j], dp[i][j - 1]) + grid[i][j];
    return dp[m - 1][n - 1];
}

function longestPalindromicSubstring(s: string): string {
    const n = s.length;
    if (n <= 1) return s;
    const dp = Array.from({ length: n }, () => Array(n).fill(false));
    let start = 0, maxLen = 1;
    for (let i = 0; i < n; i++) dp[i][i] = true;
    for (let len = 2; len <= n; len++) {
        for (let i = 0; i <= n - len; i++) {
            const j = i + len - 1;
            if (s[i] === s[j] && (len === 2 || dp[i + 1][j - 1])) {
                dp[i][j] = true;
                if (len > maxLen) { start = i; maxLen = len; }
            }
        }
    }
    return s.substring(start, start + maxLen);
}

// ============================================================
// EXAMPLES & TESTS
// ============================================================

function runExamples(): void {
    console.log("=".repeat(50));
    console.log("FIBONACCI");
    console.log("=".repeat(50));
    console.log(`\nfibMemo(10) = ${fibMemo(10)}`);
    console.log(`fibTab(10) = ${fibTab(10)}`);
    console.log(`fibOptimized(10) = ${fibOptimized(10)}`);

    console.log("\n" + "=".repeat(50));
    console.log("1D DP PROBLEMS");
    console.log("=".repeat(50));
    console.log(`\nclimbStairs(5) = ${climbStairs(5)}`);
    console.log(`rob([2,7,9,3,1]) = ${rob([2, 7, 9, 3, 1])}`);
    console.log(`coinChange([1,5,10,25], 11) = ${coinChange([1, 5, 10, 25], 11)}`);
    console.log(`lengthOfLIS([10,9,2,5,3,7,101,18]) = ${lengthOfLIS([10, 9, 2, 5, 3, 7, 101, 18])}`);

    console.log("\n" + "=".repeat(50));
    console.log("2D DP PROBLEMS");
    console.log("=".repeat(50));
    console.log(`\nuniquePaths(3, 7) = ${uniquePaths(3, 7)}`);
    console.log(`longestCommonSubsequence('abcde', 'ace') = ${longestCommonSubsequence("abcde", "ace")}`);
    console.log(`minDistance('horse', 'ros') = ${minDistance("horse", "ros")}`);

    console.log("\n" + "=".repeat(50));
    console.log("KNAPSACK");
    console.log("=".repeat(50));
    console.log(`\nknapsack01([1,2,3], [6,10,12], 5) = ${knapsack01([1, 2, 3], [6, 10, 12], 5)}`);
    console.log(`knapsack01Optimized([1,2,3], [6,10,12], 5) = ${knapsack01Optimized([1, 2, 3], [6, 10, 12], 5)}`);
    console.log(`knapsackUnbounded([1,2,3], [6,10,12], 5) = ${knapsackUnbounded([1, 2, 3], [6, 10, 12], 5)}`);

    console.log("\n" + "=".repeat(50));
    console.log("COMMON PATTERNS");
    console.log("=".repeat(50));
    console.log(`\nminCostClimbingStairs([10,15,20]) = ${minCostClimbingStairs([10, 15, 20])}`);
    console.log(`minPathSum([[1,3,1],[1,5,1],[4,2,1]]) = ${minPathSum([[1, 3, 1], [1, 5, 1], [4, 2, 1]])}`);
    console.log(`longestPalindromicSubstring('babad') = ${longestPalindromicSubstring("babad")}`);
}

runExamples();
