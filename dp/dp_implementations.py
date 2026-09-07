"""
Dynamic Programming - Complete Implementations for Interview Prep
Run: python3 dp_implementations.py
"""

from typing import List


# ============================================================
# FIBONACCI
# ============================================================

def fib_memo(n: int, memo=None) -> int:
    """Top-down with memoization"""
    if memo is None:
        memo = {}
    if n in memo:
        return memo[n]
    if n <= 1:
        return n
    memo[n] = fib_memo(n - 1, memo) + fib_memo(n - 2, memo)
    return memo[n]


def fib_tab(n: int) -> int:
    """Bottom-up tabulation"""
    if n <= 1:
        return n
    dp = [0] * (n + 1)
    dp[1] = 1
    for i in range(2, n + 1):
        dp[i] = dp[i - 1] + dp[i - 2]
    return dp[n]


def fib_optimized(n: int) -> int:
    """Space-optimized O(1)"""
    if n <= 1:
        return n
    prev2, prev1 = 0, 1
    for _ in range(2, n + 1):
        curr = prev1 + prev2
        prev2, prev1 = prev1, curr
    return prev1


# ============================================================
# 1D DP PROBLEMS
# ============================================================

def climb_stairs(n: int) -> int:
    if n <= 2:
        return n
    prev2, prev1 = 1, 2
    for _ in range(3, n + 1):
        curr = prev1 + prev2
        prev2, prev1 = prev1, curr
    return prev1


def rob(nums: List[int]) -> int:
    if not nums:
        return 0
    if len(nums) == 1:
        return nums[0]
    prev2 = nums[0]
    prev1 = max(nums[0], nums[1])
    for i in range(2, len(nums)):
        curr = max(prev1, prev2 + nums[i])
        prev2, prev1 = prev1, curr
    return prev1


def coin_change(coins: List[int], amount: int) -> int:
    dp = [float('inf')] * (amount + 1)
    dp[0] = 0
    for i in range(1, amount + 1):
        for coin in coins:
            if coin <= i:
                dp[i] = min(dp[i], dp[i - coin] + 1)
    return dp[amount] if dp[amount] != float('inf') else -1


def length_of_lis(nums: List[int]) -> int:
    if not nums:
        return 0
    dp = [1] * len(nums)
    for i in range(len(nums)):
        for j in range(i):
            if nums[j] < nums[i]:
                dp[i] = max(dp[i], dp[j] + 1)
    return max(dp)


# ============================================================
# 2D DP PROBLEMS
# ============================================================

def unique_paths(m: int, n: int) -> int:
    dp = [[1] * n for _ in range(m)]
    for i in range(1, m):
        for j in range(1, n):
            dp[i][j] = dp[i - 1][j] + dp[i][j - 1]
    return dp[m - 1][n - 1]


def longest_common_subsequence(text1: str, text2: str) -> int:
    m, n = len(text1), len(text2)
    dp = [[0] * (n + 1) for _ in range(m + 1)]
    for i in range(1, m + 1):
        for j in range(1, n + 1):
            if text1[i - 1] == text2[j - 1]:
                dp[i][j] = dp[i - 1][j - 1] + 1
            else:
                dp[i][j] = max(dp[i - 1][j], dp[i][j - 1])
    return dp[m][n]


def min_distance(word1: str, word2: str) -> int:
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


# ============================================================
# KNAPSACK VARIATIONS
# ============================================================

def knapsack_01(weights: List[int], values: List[int], capacity: int) -> int:
    n = len(weights)
    dp = [[0] * (capacity + 1) for _ in range(n + 1)]
    for i in range(1, n + 1):
        for w in range(1, capacity + 1):
            dp[i][w] = dp[i - 1][w]
            if weights[i - 1] <= w:
                dp[i][w] = max(dp[i][w], dp[i - 1][w - weights[i - 1]] + values[i - 1])
    return dp[n][capacity]


def knapsack_01_optimized(weights: List[int], values: List[int], capacity: int) -> int:
    dp = [0] * (capacity + 1)
    for i in range(len(weights)):
        for w in range(capacity, weights[i] - 1, -1):
            dp[w] = max(dp[w], dp[w - weights[i]] + values[i])
    return dp[capacity]


def knapsack_unbounded(weights: List[int], values: List[int], capacity: int) -> int:
    dp = [0] * (capacity + 1)
    for w in range(1, capacity + 1):
        for i in range(len(weights)):
            if weights[i] <= w:
                dp[w] = max(dp[w], dp[w - weights[i]] + values[i])
    return dp[capacity]


# ============================================================
# COMMON PATTERNS
# ============================================================

def min_cost_climbing_stairs(cost: List[int]) -> int:
    n = len(cost)
    prev2, prev1 = cost[0], cost[1]
    for i in range(2, n):
        curr = min(prev1, prev2) + cost[i]
        prev2, prev1 = prev1, curr
    return min(prev1, prev2)


def min_path_sum(grid: List[List[int]]) -> int:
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


def longest_palindromic_substring(s: str) -> str:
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


# ============================================================
# EXAMPLES & TESTS
# ============================================================

def run_examples():
    print("=" * 50)
    print("FIBONACCI")
    print("=" * 50)
    print(f"\nfib_memo(10) = {fib_memo(10)}")
    print(f"fib_tab(10) = {fib_tab(10)}")
    print(f"fib_optimized(10) = {fib_optimized(10)}")

    print("\n" + "=" * 50)
    print("1D DP PROBLEMS")
    print("=" * 50)
    print(f"\nclimb_stairs(5) = {climb_stairs(5)}")
    print(f"rob([2,7,9,3,1]) = {rob([2, 7, 9, 3, 1])}")
    print(f"coin_change([1,5,10,25], 11) = {coin_change([1, 5, 10, 25], 11)}")
    print(f"length_of_lis([10,9,2,5,3,7,101,18]) = {length_of_lis([10, 9, 2, 5, 3, 7, 101, 18])}")

    print("\n" + "=" * 50)
    print("2D DP PROBLEMS")
    print("=" * 50)
    print(f"\nunique_paths(3, 7) = {unique_paths(3, 7)}")
    print(f"longest_common_subsequence('abcde', 'ace') = {longest_common_subsequence('abcde', 'ace')}")
    print(f"min_distance('horse', 'ros') = {min_distance('horse', 'ros')}")

    print("\n" + "=" * 50)
    print("KNAPSACK")
    print("=" * 50)
    print(f"\nknapsack_01([1,2,3], [6,10,12], 5) = {knapsack_01([1, 2, 3], [6, 10, 12], 5)}")
    print(f"knapsack_01_optimized([1,2,3], [6,10,12], 5) = {knapsack_01_optimized([1, 2, 3], [6, 10, 12], 5)}")
    print(f"knapsack_unbounded([1,2,3], [6,10,12], 5) = {knapsack_unbounded([1, 2, 3], [6, 10, 12], 5)}")

    print("\n" + "=" * 50)
    print("COMMON PATTERNS")
    print("=" * 50)
    print(f"\nmin_cost_climbing_stairs([10,15,20]) = {min_cost_climbing_stairs([10, 15, 20])}")
    print(f"min_path_sum([[1,3,1],[1,5,1],[4,2,1]]) = {min_path_sum([[1, 3, 1], [1, 5, 1], [4, 2, 1]])}")
    print(f"longest_palindromic_substring('babad') = {longest_palindromic_substring('babad')}")


if __name__ == "__main__":
    run_examples()
