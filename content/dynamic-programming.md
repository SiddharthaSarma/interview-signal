# Dynamic Programming - Complete Interview Guide

## Table of Contents
1. [Fundamentals](#fundamentals)
2. [DP Terminology](#dp-terminology)
3. [Memoization vs Tabulation](#memoization-vs-tabulation)
4. [1D DP Problems](#1d-dp-problems)
5. [2D DP Problems](#2d-dp-problems)
6. [Knapsack Variations](#knapsack-variations)
7. [Common Patterns](#common-patterns)
8. [Time & Space Complexity](#time--space-complexity)
9. [Quick Reference](#quick-reference)
10. [Implementations](#implementations)

---

## Fundamentals

### What is Dynamic Programming?
Dynamic Programming (DP) is an optimization technique that solves problems by breaking them into **overlapping subproblems** and storing results to avoid redundant computation.

### The Two Key Properties

A problem can be solved with DP **only if** it has:

1. **Optimal Substructure** - The optimal solution can be constructed from optimal solutions of its subproblems
2. **Overlapping Subproblems** - The same subproblems are solved repeatedly

### Visual Example: Fibonacci

```
  Naive Recursion (exponential - recompute everything):

               fib(5)
              /        \
          fib(4)        fib(3)        ← fib(3) computed TWICE
         /      \       /     \
     fib(3)   fib(2) fib(2)  fib(1)  ← fib(2) computed THREE times
    /     \
  fib(2)  fib(1)                  ← repeated work everywhere!

  Time: O(2ⁿ) - exponential


  Dynamic Programming (store results - compute once):

  dp[0]=0  dp[1]=1  dp[2]=1  dp[3]=2  dp[4]=3  dp[5]=5

  Step 1: dp[0] = 0
  Step 2: dp[1] = 1
  Step 3: dp[2] = dp[0] + dp[1] = 0 + 1 = 1
  Step 4: dp[3] = dp[1] + dp[2] = 1 + 1 = 2
  Step 5: dp[4] = dp[2] + dp[3] = 1 + 2 = 3
  Step 6: dp[5] = dp[3] + dp[4] = 2 + 3 = 5

  Time: O(n) - linear!
```

### When to Use DP?

Ask yourself:
- Can the problem be broken into subproblems?
- Do subproblems overlap (get solved multiple times)?
- Can you store and reuse subproblem solutions?

If **yes** to all three → Use DP.

---

## DP Terminology

### Core Terms

| Term | Definition | Example (Fibonacci) |
|------|-----------|---------------------|
| **State** | A specific subproblem described by its parameters | `dp[i]` = i-th Fibonacci number |
| **Transition** | How to move from one state to another | `dp[i] = dp[i-1] + dp[i-2]` |
| **Base Case** | The simplest subproblem(s) with known answers | `dp[0] = 0`, `dp[1] = 1` |
| **Recurrence Relation** | Mathematical formula defining state transitions | `F(n) = F(n-1) + F(n-2)` |
| **State Space** | Total number of distinct states/subproblems | n states for Fibonacci |
| **Overlapping Subproblems** | Same subproblems solved multiple times | `fib(3)` called 2 times in `fib(5)` |
| **Optimal Substructure** | Optimal solution built from optimal sub-solutions | Shortest path uses shorter paths |

### Understanding States

A **state** is a snapshot of your problem at a given point. Think of it as "what information do I need to make a decision?"

```
  Problem: Climb stairs, 1 or 2 steps at a time. How many ways to reach step n?

  State: dp[i] = number of ways to reach step i

  Transition: dp[i] = dp[i-1] + dp[i-2]
              (reach from step i-1 with 1 step, or step i-2 with 2 steps)

  Base case:  dp[0] = 1 (1 way to be at start)
              dp[1] = 1 (1 step from start)

  State space diagram:

    [0]──1──[1]──1──[2]──2──[3]──3──[4]──5──[5]
     │           │           │           │
     └────2──────┘           │           │
                 └────2──────┘           │
                             └────2──────┘

  dp[2] = dp[1] + dp[0] = 1 + 1 = 2
  dp[3] = dp[2] + dp[1] = 2 + 1 = 3
  dp[4] = dp[3] + dp[2] = 3 + 2 = 5
  dp[5] = dp[4] + dp[3] = 5 + 3 = 8
```

### Bottom-Up vs Top-Down

```
  Top-Down (Memoization):          Bottom-Up (Tabulation):

  Start: fib(5)                    Start: fib(0)
         ↓                                ↓
  fib(4) → fib(3) → fib(2)      fib(0) → fib(1) → fib(2) → ... → fib(5)
         ↓                                ↑
  fib(3)  ← already stored!       Build from base cases UP to answer
         ↓
  Uses: Recursion + Cache         Uses: Iteration + Array/Table

  "Start big, break down"         "Start small, build up"
```

---

## Memoization vs Tabulation

### 1. Memoization (Top-Down)

Start from the main problem, recurse down, cache results.

**Python**
```python
def fib_memo(n, memo=None):
    if memo is None:
        memo = {}
    if n in memo:
        return memo[n]
    if n <= 1:
        return n
    memo[n] = fib_memo(n - 1, memo) + fib_memo(n - 2, memo)
    return memo[n]
```

**C++**
```cpp
int fibMemo(int n, vector<int>& memo) {
    if (memo[n] != -1) return memo[n];
    if (n <= 1) return n;
    memo[n] = fibMemo(n - 1, memo) + fibMemo(n - 2, memo);
    return memo[n];
}

int fib(int n) {
    vector<int> memo(n + 1, -1);
    return fibMemo(n, memo);
}
```

**TypeScript**
```typescript
function fibMemo(n: number, memo: Map<number, number> = new Map()): number {
    if (memo.has(n)) return memo.get(n)!;
    if (n <= 1) return n;
    const result = fibMemo(n - 1, memo) + fibMemo(n - 2, memo);
    memo.set(n, result);
    return result;
}
```

### 2. Tabulation (Bottom-Up)

Start from base cases, build up iteratively.

**Python**
```python
def fib_tab(n):
    if n <= 1:
        return n
    dp = [0] * (n + 1)
    dp[0], dp[1] = 0, 1
    for i in range(2, n + 1):
        dp[i] = dp[i - 1] + dp[i - 2]
    return dp[n]
```

**C++**
```cpp
int fibTab(int n) {
    if (n <= 1) return n;
    vector<int> dp(n + 1);
    dp[0] = 0; dp[1] = 1;
    for (int i = 2; i <= n; i++)
        dp[i] = dp[i - 1] + dp[i - 2];
    return dp[n];
}
```

**TypeScript**
```typescript
function fibTab(n: number): number {
    if (n <= 1) return n;
    const dp = Array(n + 1).fill(0);
    dp[1] = 1;
    for (let i = 2; i <= n; i++)
        dp[i] = dp[i - 1] + dp[i - 2];
    return dp[n];
}
```

### Space Optimization

Most 1D DP problems only need the last few values, not the entire array.

**Python**
```python
def fib_optimized(n):
    if n <= 1:
        return n
    prev2, prev1 = 0, 1
    for i in range(2, n + 1):
        curr = prev1 + prev2
        prev2 = prev1
        prev1 = curr
    return prev1
```

**C++**
```cpp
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
```

**TypeScript**
```typescript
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
```

### Comparison

```
  Memoization (Top-Down):          Tabulation (Bottom-Up):
  ┌─────────────────────┐          ┌─────────────────────┐
  │ ✓ Natural (uses      │          │ ✓ No recursion       │
  │   recursion)         │          │ ✓ No stack overflow   │
  │ ✓ Only computes      │          │ ✓ Computes all states │
  │   needed states      │          │ ✓ Usually faster      │
  │ ✗ Stack overflow     │          │ ✗ May compute unneeded│
  │   for deep recursion │          │   states              │
  │ ✗ Recursion overhead │          │ ✗ Must define order    │
  └─────────────────────┘          └─────────────────────┘
```

| Aspect | Memoization | Tabulation |
|--------|-------------|------------|
| Direction | Top-down | Bottom-up |
| Technique | Recursion + Cache | Iteration + Array |
| Stack | Uses call stack | No recursion |
| Speed | Slightly slower (recursion overhead) | Faster (iteration) |
| Space | O(n) + recursion | O(n) |
| Ease | More intuitive | Need to define order |

---

## 1D DP Problems

### Problem 1: Climbing Stairs

**Problem**: You can climb 1 or 2 steps at a time. How many distinct ways to reach step n?

```
  Steps: [0] ──1── [1] ──1── [2] ──2── [3] ──3── [4] ──5── [5]

  dp[0] = 1  (1 way: stay)
  dp[1] = 1  (1 way: take 1 step)
  dp[2] = dp[1] + dp[0] = 2  (1+1 or 2)
  dp[3] = dp[2] + dp[1] = 3  (1+1+1, 1+2, 2+1)
  dp[4] = dp[3] + dp[2] = 5
  dp[5] = dp[4] + dp[3] = 8
```

**Python**
```python
def climb_stairs(n):
    if n <= 2:
        return n
    dp = [0] * (n + 1)
    dp[1], dp[2] = 1, 2
    for i in range(3, n + 1):
        dp[i] = dp[i - 1] + dp[i - 2]
    return dp[n]

# Space optimized
def climb_stairs_optimized(n):
    if n <= 2:
        return n
    prev2, prev1 = 1, 2
    for _ in range(3, n + 1):
        curr = prev1 + prev2
        prev2 = prev1
        prev1 = curr
    return prev1
```

**C++**
```cpp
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
```

**TypeScript**
```typescript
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
```

### Problem 2: House Robber

**Problem**: You can rob houses, but can't rob adjacent houses. Maximize profit.

```
  Houses:  [2, 7, 9, 3, 1]

  Decision tree (rob or skip):

              House 0 (val=2)
             /              \
         ROB (2)          SKIP (0)
            /                  \
       House 1 (skip)      House 1 (val=7)
       /         \          /          \
   ROB(2+9)  SKIP(2+0)  ROB(0+7)   SKIP(0+0)

  State: dp[i] = max profit from houses 0 to i
  Transition: dp[i] = max(dp[i-1], dp[i-2] + nums[i])
              (skip house i, OR rob house i + best from i-2)

  dp[0] = 2
  dp[1] = max(2, 7) = 7
  dp[2] = max(7, 2+9) = 11
  dp[3] = max(11, 7+3) = 11
  dp[4] = max(11, 11+1) = 12

  Answer: 12 (rob houses 0, 2, 4)
```

**Python**
```python
def rob(nums):
    if not nums:
        return 0
    if len(nums) == 1:
        return nums[0]
    prev2 = nums[0]
    prev1 = max(nums[0], nums[1])
    for i in range(2, len(nums)):
        curr = max(prev1, prev2 + nums[i])
        prev2 = prev1
        prev1 = curr
    return prev1
```

**C++**
```cpp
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
```

**TypeScript**
```typescript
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
```

### Problem 3: Coin Change

**Problem**: Find the minimum number of coins to make an amount.

```
  Coins: [1, 5, 10, 25], Amount: 11

  dp[i] = min coins to make amount i
  dp[0] = 0  (0 coins to make amount 0)

  dp[1] = dp[1-1] + 1 = dp[0] + 1 = 1
  dp[2] = dp[2-1] + 1 = dp[1] + 1 = 2
  dp[5] = min(dp[5-1]+1, dp[5-5]+1) = min(dp[4]+1, dp[0]+1) = min(5, 1) = 1
  ...
  dp[11] = min(dp[11-1]+1, dp[11-5]+1, dp[11-10]+1)
         = min(dp[10]+1, dp[6]+1, dp[1]+1)
         = min(1+1, 2+1, 1+1)
         = 2  (one 10¢ + one 1¢)
```

**Python**
```python
def coin_change(coins, amount):
    dp = [float('inf')] * (amount + 1)
    dp[0] = 0
    for i in range(1, amount + 1):
        for coin in coins:
            if coin <= i:
                dp[i] = min(dp[i], dp[i - coin] + 1)
    return dp[amount] if dp[amount] != float('inf') else -1
```

**C++**
```cpp
int coinChange(vector<int>& coins, int amount) {
    vector<int> dp(amount + 1, amount + 1);
    dp[0] = 0;
    for (int i = 1; i <= amount; i++)
        for (int coin : coins)
            if (coin <= i)
                dp[i] = min(dp[i], dp[i - coin] + 1);
    return dp[amount] > amount ? -1 : dp[amount];
}
```

**TypeScript**
```typescript
function coinChange(coins: number[], amount: number): number {
    const dp = Array(amount + 1).fill(Infinity);
    dp[0] = 0;
    for (let i = 1; i <= amount; i++)
        for (const coin of coins)
            if (coin <= i)
                dp[i] = Math.min(dp[i], dp[i - coin] + 1);
    return dp[amount] === Infinity ? -1 : dp[amount];
}
```

### Problem 4: Longest Increasing Subsequence (LIS)

```
  Array: [10, 9, 2, 5, 3, 7, 101, 18]

  dp[i] = length of LIS ending at index i

  Index:   0   1   2   3   4   5    6    7
  Array:  10   9   2   5   3   7  101   18
  dp:      1   1   1   2   2   3    4    4

  dp[0] = 1  (just [10])
  dp[1] = 1  (just [9], 9 < 10 so can't extend)
  dp[2] = 1  (just [2])
  dp[3] = 2  ([2, 5])
  dp[4] = 2  ([2, 3])
  dp[5] = 3  ([2, 3, 7] or [2, 5, 7])
  dp[6] = 4  ([2, 3, 7, 101])
  dp[7] = 4  ([2, 3, 7, 18])

  Answer: max(dp) = 4
  LIS: [2, 3, 7, 101]
```

**Python**
```python
def length_of_lis(nums):
    if not nums:
        return 0
    dp = [1] * len(nums)
    for i in range(len(nums)):
        for j in range(i):
            if nums[j] < nums[i]:
                dp[i] = max(dp[i], dp[j] + 1)
    return max(dp)
```

**C++**
```cpp
int lengthOfLIS(vector<int>& nums) {
    if (nums.empty()) return 0;
    vector<int> dp(nums.size(), 1);
    int maxLen = 1;
    for (int i = 0; i < nums.size(); i++) {
        for (int j = 0; j < i; j++) {
            if (nums[j] < nums[i])
                dp[i] = max(dp[i], dp[j] + 1);
        }
        maxLen = max(maxLen, dp[i]);
    }
    return maxLen;
}
```

**TypeScript**
```typescript
function lengthOfLIS(nums: number[]): number {
    if (nums.length === 0) return 0;
    const dp = Array(nums.length).fill(1);
    let maxLen = 1;
    for (let i = 0; i < nums.length; i++) {
        for (let j = 0; j < i; j++) {
            if (nums[j] < nums[i])
                dp[i] = Math.max(dp[i], dp[j] + 1);
        }
        maxLen = Math.max(maxLen, dp[i]);
    }
    return maxLen;
}
```

---

## 2D DP Problems

### Problem 1: Unique Paths (Grid)

**Problem**: Count paths from top-left to bottom-right, only moving right or down.

```
  Grid: 3 x 7

      →   →   →   →   →   →
    ┌───┬───┬───┬───┬───┬───┬───┐
  ↓ │ 1 │ 1 │ 1 │ 1 │ 1 │ 1 │ 1 │
    ├───┼───┼───┼───┼───┼───┼───┤
  ↓ │ 1 │ 2 │ 3 │ 4 │ 5 │ 6 │ 7 │
    ├───┼───┼───┼───┼───┼───┼───┤
  ↓ │ 1 │ 3 │ 6 │10 │15 │21 │28 │
    └───┴───┴───┴───┴───┴───┴───┘

  dp[i][j] = dp[i-1][j] + dp[i][j-1]
  (paths from above + paths from left)

  First row & column = 1 (only one way)
  Answer: dp[2][6] = 28
```

**Python**
```python
def unique_paths(m, n):
    dp = [[1] * n for _ in range(m)]
    for i in range(1, m):
        for j in range(1, n):
            dp[i][j] = dp[i - 1][j] + dp[i][j - 1]
    return dp[m - 1][n - 1]
```

**C++**
```cpp
int uniquePaths(int m, int n) {
    vector<vector<int>> dp(m, vector<int>(n, 1));
    for (int i = 1; i < m; i++)
        for (int j = 1; j < n; j++)
            dp[i][j] = dp[i - 1][j] + dp[i][j - 1];
    return dp[m - 1][n - 1];
}
```

**TypeScript**
```typescript
function uniquePaths(m: number, n: number): number {
    const dp = Array.from({ length: m }, () => Array(n).fill(1));
    for (let i = 1; i < m; i++)
        for (let j = 1; j < n; j++)
            dp[i][j] = dp[i - 1][j] + dp[i][j - 1];
    return dp[m - 1][n - 1];
}
```

### Problem 2: Longest Common Subsequence (LCS)

**Problem**: Find the length of the longest subsequence common to two strings.

```
  text1 = "abcde", text2 = "ace"

       ""  a   c   e
  ""    0  0   0   0
   a    0  1   1   1
   b    0  1   1   1
   c    0  1   2   2
   d    0  1   2   2
   e    0  1   2   3

  If text1[i] == text2[j]:
    dp[i][j] = dp[i-1][j-1] + 1
  Else:
    dp[i][j] = max(dp[i-1][j], dp[i][j-1])

  Answer: dp[5][3] = 3 (LCS = "ace")
```

**Python**
```python
def longest_common_subsequence(text1, text2):
    m, n = len(text1), len(text2)
    dp = [[0] * (n + 1) for _ in range(m + 1)]
    for i in range(1, m + 1):
        for j in range(1, n + 1):
            if text1[i - 1] == text2[j - 1]:
                dp[i][j] = dp[i - 1][j - 1] + 1
            else:
                dp[i][j] = max(dp[i - 1][j], dp[i][j - 1])
    return dp[m][n]
```

**C++**
```cpp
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
```

**TypeScript**
```typescript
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
```

### Problem 3: Edit Distance (Levenshtein)

**Problem**: Minimum operations (insert, delete, replace) to convert word1 to word2.

```
  word1 = "horse", word2 = "ros"

       ""  r   o   s
  ""    0  1   2   3
   h    1  1   2   3
   o    2  2   1   2
   r    3  2   2   2
   s    4  3   3   2
   e    5  4   4   3

  If word1[i] == word2[j]:
    dp[i][j] = dp[i-1][j-1]  (no operation needed)
  Else:
    dp[i][j] = 1 + min(
      dp[i-1][j],     (delete)
      dp[i][j-1],     (insert)
      dp[i-1][j-1]    (replace)
    )

  Answer: dp[5][3] = 3
  (horse → rorse → rose → ros)
```

**Python**
```python
def min_distance(word1, word2):
    m, n = len(word1), len(word2)
    dp = [[0] * (n + 1) for _ in range(m + 1)]
    for i in range(m + 1):
        dp[i][0] = i
    for j in range(n + 1):
        dp[0][j] = j
    for i in range(1, m + 1):
        for j in range(1, n + 1):
            if word1[i - 1] == word2[j - 1]:
                dp[i][j] = dp[i - 1][j - 1]
            else:
                dp[i][j] = 1 + min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1])
    return dp[m][n]
```

**C++**
```cpp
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
```

**TypeScript**
```typescript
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
```

---

## Knapsack Variations

### 0/1 Knapsack

**Problem**: Given items with weights and values, maximize value within a weight limit. Each item can be used **at most once**.

```
  Items:  [(w=1,v=6), (w=2,v=10), (w=3,v=12)]
  Capacity: 5

  dp[i][w] = max value using first i items with capacity w

           Capacity:  0   1   2   3   4   5
  0 items:           0   0   0   0   0   0
  item 0 (1,6):      0   6   6   6   6   6
  item 1 (2,10):     0   6  10  16  16  16
  item 2 (3,12):     0   6  10  16  18  22

  Transition:
    dp[i][w] = max(dp[i-1][w],                    // skip item i
                   dp[i-1][w - weight[i]] + value[i])  // take item i

  Answer: dp[3][5] = 22 (items 1 and 2: 10+12=22)
```

**Python**
```python
def knapsack_01(weights, values, capacity):
    n = len(weights)
    dp = [[0] * (capacity + 1) for _ in range(n + 1)]
    for i in range(1, n + 1):
        for w in range(1, capacity + 1):
            dp[i][w] = dp[i - 1][w]
            if weights[i - 1] <= w:
                dp[i][w] = max(dp[i][w], dp[i - 1][w - weights[i - 1]] + values[i - 1])
    return dp[n][capacity]

# Space optimized (1D)
def knapsack_01_optimized(weights, values, capacity):
    n = len(weights)
    dp = [0] * (capacity + 1)
    for i in range(n):
        for w in range(capacity, weights[i] - 1, -1):  # Reverse order!
            dp[w] = max(dp[w], dp[w - weights[i]] + values[i])
    return dp[capacity]
```

**C++**
```cpp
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

// Space optimized
int knapsack01Opt(vector<int>& weights, vector<int>& values, int capacity) {
    int n = weights.size();
    vector<int> dp(capacity + 1, 0);
    for (int i = 0; i < n; i++)
        for (int w = capacity; w >= weights[i]; w--)
            dp[w] = max(dp[w], dp[w - weights[i]] + values[i]);
    return dp[capacity];
}
```

**TypeScript**
```typescript
function knapsack01(weights: number[], values: number[], capacity: number): number {
    const n = weights.length;
    const dp: number[][] = Array.from({ length: n + 1 }, () => Array(capacity + 1).fill(0));
    for (let i = 1; i <= n; i++) {
        for (let w = 1; w <= capacity; w++) {
            dp[i][w] = dp[i - 1][w];
            if (weights[i - 1] <= w)
                dp[i][w] = Math.max(dp[i][w], dp[i - 1][w - weights[i - 1]] + values[i - 1]);
        }
    }
    return dp[n][capacity];
}

// Space optimized
function knapsack01Opt(weights: number[], values: number[], capacity: number): number {
    const n = weights.length;
    const dp = Array(capacity + 1).fill(0);
    for (let i = 0; i < n; i++)
        for (let w = capacity; w >= weights[i]; w--)
            dp[w] = Math.max(dp[w], dp[w - weights[i]] + values[i]);
    return dp[capacity];
}
```

### Unbounded Knapsack

**Problem**: Same as 0/1 knapsack, but each item can be used **unlimited times**.

```
  Difference in transition:

  0/1 Knapsack:       dp[i][w] = max(dp[i-1][w], dp[i-1][w-wt] + val)
                      ↑ use i-1 (previous row) - item used once

  Unbounded:          dp[i][w] = max(dp[i-1][w], dp[i][w-wt] + val)
                      ↑ use i (same row) - item can be reused

  Key difference: In the space-optimized 1D version:
  - 0/1: iterate capacity in REVERSE (so each item used once)
  - Unbounded: iterate capacity FORWARD (so items can be reused)
```

**Python**
```python
def knapsack_unbounded(weights, values, capacity):
    dp = [0] * (capacity + 1)
    for w in range(1, capacity + 1):
        for i in range(len(weights)):
            if weights[i] <= w:
                dp[w] = max(dp[w], dp[w - weights[i]] + values[i])
    return dp[capacity]
```

**C++**
```cpp
int knapsackUnbounded(vector<int>& weights, vector<int>& values, int capacity) {
    vector<int> dp(capacity + 1, 0);
    for (int w = 1; w <= capacity; w++)
        for (int i = 0; i < weights.size(); i++)
            if (weights[i] <= w)
                dp[w] = max(dp[w], dp[w - weights[i]] + values[i]);
    return dp[capacity];
}
```

**TypeScript**
```typescript
function knapsackUnbounded(weights: number[], values: number[], capacity: number): number {
    const dp = Array(capacity + 1).fill(0);
    for (let w = 1; w <= capacity; w++)
        for (let i = 0; i < weights.length; i++)
            if (weights[i] <= w)
                dp[w] = Math.max(dp[w], dp[w - weights[i]] + values[i]);
    return dp[capacity];
}
```

---

## Common Patterns

### Pattern 1: Linear Sequence DP

```
  Template: dp[i] depends on dp[i-1] (and sometimes dp[i-2])

  Problems:
  - Fibonacci numbers
  - Climbing stairs
  - House robber
  - Min cost climbing stairs
```

**Python**
```python
def min_cost_climbing_stairs(cost):
    n = len(cost)
    prev2, prev1 = cost[0], cost[1]
    for i in range(2, n):
        curr = min(prev1, prev2) + cost[i]
        prev2, prev1 = prev1, curr
    return min(prev1, prev2)
```

**C++**
```cpp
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
```

**TypeScript**
```typescript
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
```

### Pattern 2: Grid DP

```
  Template: dp[i][j] depends on dp[i-1][j] and dp[i][j-1]

  Problems:
  - Unique paths
  - Minimum path sum
  - Dungeon game
  - Cherry pickup
```

**Python**
```python
def min_path_sum(grid):
    m, n = len(grid), len(grid[0])
    dp = [[0] * n for _ in range(m)]
    dp[0][0] = grid[0][0]
    for i in range(1, m):
        dp[i][0] = dp[i - 1][0] + grid[i][0]
    for j in range(1, n):
        dp[0][j] = dp[0][j - 1] + grid[0][j]
    for i in range(1, m):
        for j in range(1, n):
            dp[i][j] = min(dp[i - 1][j], dp[i][j - 1]) + grid[i][j]
    return dp[m - 1][n - 1]
```

**C++**
```cpp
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
```

**TypeScript**
```typescript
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
```

### Pattern 3: Two String DP

```
  Template: dp[i][j] = result for text1[0..i] and text2[0..j]

  Problems:
  - Longest common subsequence
  - Edit distance
  - Distinct subsequences
  - Interleaving string
```

### Pattern 4: Subset/Knapsack DP

```
  Template: dp[w] = result with capacity/sum w

  Problems:
  - 0/1 Knapsack
  - Unbounded knapsack
  - Partition equal subset sum
  - Target sum
  - Coin change
```

### Pattern 5: Interval DP

```
  Template: dp[i][j] = result for range [i..j]

  Problems:
  - Burst balloons
  - Stone game
  - Longest palindromic substring
```

**Python**
```python
def longest_palindromic_substring(s):
    n = len(s)
    if n <= 1:
        return s
    dp = [[False] * n for _ in range(n)]
    start, max_len = 0, 1
    for i in range(n):
        dp[i][i] = True
    for length in range(2, n + 1):
        for i in range(n - length + 1):
            j = i + length - 1
            if s[i] == s[j] and (length == 2 or dp[i + 1][j - 1]):
                dp[i][j] = True
                if length > max_len:
                    start = i
                    max_len = length
    return s[start:start + max_len]
```

**C++**
```cpp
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
```

**TypeScript**
```typescript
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
```

---

## Time & Space Complexity

| Problem | Time | Space | Space (Optimized) |
|---------|------|-------|--------------------|
| Fibonacci | O(n) | O(n) | O(1) |
| Climbing Stairs | O(n) | O(n) | O(1) |
| House Robber | O(n) | O(n) | O(1) |
| Coin Change | O(n * amount) | O(amount) | O(amount) |
| LIS | O(n²) | O(n) | O(n) |
| Unique Paths | O(m * n) | O(m * n) | O(n) |
| LCS | O(m * n) | O(m * n) | O(min(m,n)) |
| Edit Distance | O(m * n) | O(m * n) | O(n) |
| 0/1 Knapsack | O(n * W) | O(n * W) | O(W) |
| Unbounded Knapsack | O(n * W) | O(W) | O(W) |

---

## Quick Reference

### DP Problem Solving Framework

1. **Define the state**: What does `dp[i]` (or `dp[i][j]`) represent?
2. **Find the recurrence**: How does the current state relate to previous states?
3. **Identify base cases**: What are the simplest subproblems with known answers?
4. **Determine order**: Bottom-up or top-down?
5. **Consider optimizations**: Can you reduce space?

### When to Use DP?

```
  Checklist:
  ✓ Can the problem be broken into subproblems?
  ✓ Do subproblems overlap (solved multiple times)?
  ✓ Does it have optimal substructure?
  → If all yes, USE DP!
```

### DP vs Greedy vs Divide & Conquer

```
  DP:                  Greedy:              Divide & Conquer:
  ┌──────────────┐     ┌──────────────┐     ┌──────────────┐
  │ Overlapping  │     │ Local optimal │     │ Independent  │
  │ subproblems  │     │ at each step  │     │ subproblems  │
  │              │     │              │     │              │
  │ ✓ Stores all │     │ ✓ No storing │     │ ✓ No overlap │
  │   solutions  │     │   past solns │     │   (like MS)  │
  │ ✗ More memory│     │ ✗ May not be │     │ ✗ Redundant  │
  │              │     │   globally    │     │   computation│
  │              │     │   optimal    │     │              │
  └──────────────┘     └──────────────┘     └──────────────┘
```

### Common Mistakes
1. Forgetting base cases
2. Wrong iteration order (especially in space-optimized knapsack)
3. Not recognizing overlapping subproblems
4. Using recursion without memoization
5. Confusing 0/1 vs unbounded knapsack (reverse vs forward iteration)

### Problems by Difficulty

**Easy**: Climbing Stairs, Fibonacci, N-th Tribonacci, Min Cost Climbing Stairs

**Medium**: House Robber, Coin Change, LIS, Unique Paths, LCS, Jump Game, Combination Sum, Word Break, Decode Ways

**Hard**: Edit Distance, Burst Balloons, Regular Expression Matching, Wildcard Matching, Cherry Pickup, Palindrome Partitioning II

---

## Implementations

Full implementations available in:
- **Python**: `dp_implementations.py`
- **C++**: `dp_implementations.cpp`
- **TypeScript**: `dp_implementations.ts`

### Running Python
```bash
python3 dp_implementations.py
```

### Running C++
```bash
g++ -std=c++17 -o dp dp_implementations.cpp
./dp
```

### Running TypeScript
```bash
npx ts-node dp_implementations.ts
```

---

*Last Updated: July 2026*
