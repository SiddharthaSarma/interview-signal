# Binary Search — Complete Interview Guide

## Table of Contents
1. [What is Binary Search?](#what-is-binary-search)
2. [The Classic Template](#the-classic-template)
3. [Lower Bound & Upper Bound](#lower-bound--upper-bound)
4. [Binary Search on Answers](#binary-search-on-answers)
5. [Common Patterns & Problems](#common-patterns--problems)
6. [Time & Space Complexity](#time--space-complexity)
7. [Quick Reference](#quick-reference)
8. [Interview Q&A](#interview-q--a)
9. [Implementations](#implementations)

---

## What is Binary Search?

**Binary search** finds a target in a **sorted** array by repeatedly halving the search space. After each comparison, half the remaining elements are discarded — so the search takes **O(log n)**.

```
Searching for 5 in [1, 2, 3, 4, 5, 6, 7, 8, 9]:

Step 1: mid = 4 → [1, 2, 3, 4, 5, 6, 7, 8, 9]   value 5 = 5 → found!
                       ↑ mid
```

```
Searching for 0 in [1, 2, 3, 4, 5]:

Step 1: mid = 2 → [1, 2, 3, 4, 5]   value 3 > 0 → search left half
                       ↑
Step 2: mid = 0 → [1, 2]            value 1 > 0 → search left half
                   ↑
Step 3: range empty → return -1
```

**Why it matters in interviews:**
- O(log n) is *exponentially* better than O(n): 10⁹ elements → 30 steps
- The "sorted array" requirement is the *key insight* — recognizing when a search space is effectively sorted unlocks binary search on **answers**, not just arrays
- **Binary search on answers** is one of the most common "hard" problem patterns: if you can write `check(x)` that's monotonic, you can binary search x

### The critical requirement: monotonicity

Binary search needs a **monotonic** structure — false, false, ..., true (or true, ..., false). For arrays that means **sorted**. For answers it means the predicate flips exactly once:

```
predicate(x):  false false false false true true true true
                          ↑ first true  ← what binary search finds
```

---

## The Classic Template

**Python**
```python
def binary_search(nums, target):
    """Classic binary search on a sorted array. Returns index or -1."""
    low, high = 0, len(nums) - 1
    while low <= high:
        mid = low + (high - low) // 2   # avoids overflow in C++/Java
        if nums[mid] == target:
            return mid
        if nums[mid] < target:
            low = mid + 1
        else:
            high = mid - 1
    return -1
```

**C++**
```cpp
int binarySearch(const vector<int>& nums, int target) {
    int low = 0, high = (int)nums.size() - 1;
    while (low <= high) {
        int mid = low + (high - low) / 2;   // avoids overflow
        if (nums[mid] == target) return mid;
        if (nums[mid] < target) low = mid + 1;
        else high = mid - 1;
    }
    return -1;
}
```

**TypeScript**
```typescript
function binarySearch(nums: number[], target: number): number {
    let low = 0, high = nums.length - 1;
    while (low <= high) {
        const mid = low + Math.floor((high - low) / 2);
        if (nums[mid] === target) return mid;
        if (nums[mid] < target) low = mid + 1;
        else high = mid - 1;
    }
    return -1;
}
```

### The three invariants to get right

1. **`mid = low + (high - low) // 2`** — not `(low + high) // 2`, which overflows in C++/Java for huge arrays
2. **Loop condition** — `low <= high` for the "return exact index" form; `low < high` for the "narrow to one candidate" form
3. **The update** — after `nums[mid] < target`, `low = mid + 1`; else `high = mid - 1`. One of the two *must* exclude `mid` or you loop forever.

### Off-by-one decision tree

| What you need | Loop | Update |
|---------------|------|--------|
| Exact index (or -1) | `low <= high` | `low = mid + 1` / `high = mid - 1` |
| First `true` in `FF..TT` | `low < high` | `low = mid + 1` / `high = mid` |
| First `true` — careful with `low < high` + `low = mid` | needs `mid = (low + high + 1) // 2` | to avoid infinite loop |

> **The `low = mid` trap:** if your update can be `low = mid` (e.g. "find the last true"), use `mid = (low + high + 1) // 2` (upper mid). With the plain lower mid, `low = mid` never shrinks the range when `high - low == 1`.

---

## Lower Bound & Upper Bound

The most reusable binary search variants — they answer "where does this value fit?" and need no `==` check at all.

| Function | Returns | Python | C++ |
|----------|---------|--------|-----|
| `lower_bound(x)` | First index with value **≥ x** | `bisect_left` | `std::lower_bound` |
| `upper_bound(x)` | First index with value **> x** | `bisect_right` | `std::upper_bound` |

For `arr = [1, 2, 2, 2, 3, 4]`:

| Query | Result | Meaning |
|-------|--------|---------|
| `lower_bound(2)` | 1 | first 2 |
| `upper_bound(2)` | 4 | first value > 2 |
| `upper_bound(2) - lower_bound(2)` | 3 | **count of 2s** |
| `lower_bound(5)` | 6 | past the end (insertion point) |
| `upper_bound(0)` | 0 | before the start |

**Python**
```python
def lower_bound(nums, target):
    """First index with nums[i] >= target (insertion point for equal-or-greater).

    Python's bisect_left.
    """
    low, high = 0, len(nums)
    while low < high:
        mid = low + (high - low) // 2
        if nums[mid] < target:
            low = mid + 1
        else:
            high = mid
    return low


def upper_bound(nums, target):
    """First index with nums[i] > target (insertion point strictly after equals).

    Python's bisect_right.
    """
    low, high = 0, len(nums)
    while low < high:
        mid = low + (high - low) // 2
        if nums[mid] <= target:
            low = mid + 1
        else:
            high = mid
    return low
```

**C++**
```cpp
int lowerBound(const vector<int>& nums, int target) {
    // First index with nums[i] >= target (std::lower_bound).
    int low = 0, high = (int)nums.size();
    while (low < high) {
        int mid = low + (high - low) / 2;
        if (nums[mid] < target) low = mid + 1;
        else high = mid;
    }
    return low;
}

int upperBound(const vector<int>& nums, int target) {
    // First index with nums[i] > target (std::upper_bound).
    int low = 0, high = (int)nums.size();
    while (low < high) {
        int mid = low + (high - low) / 2;
        if (nums[mid] <= target) low = mid + 1;
        else high = mid;
    }
    return low;
}
```

**TypeScript**
```typescript
function lowerBound(nums: number[], target: number): number {
    // First index with nums[i] >= target.
    let low = 0, high = nums.length;
    while (low < high) {
        const mid = low + Math.floor((high - low) / 2);
        if (nums[mid] < target) low = mid + 1;
        else high = mid;
    }
    return low;
}

function upperBound(nums: number[], target: number): number {
    // First index with nums[i] > target.
    let low = 0, high = nums.length;
    while (low < high) {
        const mid = low + Math.floor((high - low) / 2);
        if (nums[mid] <= target) low = mid + 1;
        else high = mid;
    }
    return low;
}
```

**The one-line difference:** `lower_bound` uses `nums[mid] < target`, `upper_bound` uses `nums[mid] <= target`. Everything else is identical.

**Superpower:** `upper_bound - lower_bound` gives you the **count of a value** in a sorted array in O(log n) — no linear scan.

---

## Binary Search on Answers

The pattern that turns "hard" problems into "medium":

> If you can phrase the problem as **"find the smallest/largest x such that `check(x)` is true"**, and `check(x)` is **monotonic**, then binary search x.

**The monotonic predicate for Koko Eating Bananas (LC 875):**

```
hours_needed(speed) is non-increasing in speed:

speed:     1     2     3     4     5     6   ...
hours:    50    25    17    13    11     9   ...
                  ↑ first speed with hours <= 8 is the answer (binary search!)
```

```mermaid
flowchart TD
    subgraph Pred["Predicate: hours_needed(speed) ≤ h — false then true, flips once"]
        direction TB
        P1(("false")) --> P2(("false"))
        P2 --> P3(("false"))
        P3 --> P4(("true ★"))
        P4 --> P5(("true"))
        P5 --> P6(("true"))
    end
```

**The universal "find first true" skeleton:**

```python
low, high = feasible_low, feasible_high   # inclusive range of answers
while low < high:
    mid = low + (high - low) // 2
    if check(mid):
        high = mid          # mid works → try smaller
    else:
        low = mid + 1       # mid fails → must be bigger
return low                  # first working value
```

### Recognizing answer-search problems

| Problem | Search space | check(x) |
|---------|-------------|----------|
| Koko Eating Bananas (875) | speed (1..max pile) | can finish in ≤ h hours? |
| Split Array Largest Sum (410) | max subarray sum | can split into ≤ k parts with each ≤ x? |
| Find Kth Smallest in Matrix (378) | value (min..max cell) | are there ≥ k elements ≤ x? |
| Capacity To Ship Packages (1011) | capacity | can ship in ≤ d days? |
| Magnetic Force Between Balls (1552) | force | can place m balls with spacing ≥ x? |
| Median of Two Sorted Arrays (4) | cut position | is the cut valid? |

---

## Common Patterns & Problems

### Pattern 1: Search in Rotated Sorted Array — LC 33

A rotated sorted array has **two sorted halves**. At each step, one half is guaranteed sorted — check if the target lies inside it, else search the other half.

```
nums = [4, 5, 6, 7, 0, 1, 2], target = 0

mid = 3 (7): left half [4,5,6,7] is sorted, but 0 ∉ [4,7] → go right
mid = 5 (1): left half [0,1,2] is sorted, and 0 ∈ [0,1] → go left
mid = 4 (0): found!
```

**Python**
```python
def search_rotated(nums, target):
    """LC 33 — search in a rotated sorted array. Returns index or -1."""
    low, high = 0, len(nums) - 1
    while low <= high:
        mid = low + (high - low) // 2
        if nums[mid] == target:
            return mid
        if nums[low] <= nums[mid]:        # left half is sorted
            if nums[low] <= target < nums[mid]:
                high = mid - 1
            else:
                low = mid + 1
        else:                             # right half is sorted
            if nums[mid] < target <= nums[high]:
                low = mid + 1
            else:
                high = mid - 1
    return -1
```

**C++**
```cpp
int searchRotated(const vector<int>& nums, int target) {
    int low = 0, high = (int)nums.size() - 1;
    while (low <= high) {
        int mid = low + (high - low) / 2;
        if (nums[mid] == target) return mid;
        if (nums[low] <= nums[mid]) {          // left half is sorted
            if (nums[low] <= target && target < nums[mid]) high = mid - 1;
            else low = mid + 1;
        } else {                               // right half is sorted
            if (nums[mid] < target && target <= nums[high]) low = mid + 1;
            else high = mid - 1;
        }
    }
    return -1;
}
```

**TypeScript**
```typescript
function searchRotated(nums: number[], target: number): number {
    let low = 0, high = nums.length - 1;
    while (low <= high) {
        const mid = low + Math.floor((high - low) / 2);
        if (nums[mid] === target) return mid;
        if (nums[low] <= nums[mid]) {          // left half is sorted
            if (nums[low] <= target && target < nums[mid]) high = mid - 1;
            else low = mid + 1;
        } else {                               // right half is sorted
            if (nums[mid] < target && target <= nums[high]) low = mid + 1;
            else high = mid - 1;
        }
    }
    return -1;
}
```

### Pattern 2: Search a 2D Matrix — LC 74

A matrix where **each row is sorted and each row's last element < next row's first** is effectively one sorted array of length m·n. Binary search it with `matrix[mid / cols][mid % cols]`.

**Python**
```python
def search_matrix(matrix, target):
    """LC 74 — search a row-and-column sorted matrix. O(log(m*n))."""
    rows, cols = len(matrix), len(matrix[0])
    low, high = 0, rows * cols - 1
    while low <= high:
        mid = low + (high - low) // 2
        val = matrix[mid // cols][mid % cols]
        if val == target:
            return True
        if val < target:
            low = mid + 1
        else:
            high = mid - 1
    return False
```

**C++**
```cpp
bool searchMatrix(const vector<vector<int>>& matrix, int target) {
    int rows = matrix.size(), cols = matrix[0].size();
    int low = 0, high = rows * cols - 1;
    while (low <= high) {
        int mid = low + (high - low) / 2;
        int val = matrix[mid / cols][mid % cols];
        if (val == target) return true;
        if (val < target) low = mid + 1;
        else high = mid - 1;
    }
    return false;
}
```

**TypeScript**
```typescript
function searchMatrix(matrix: number[][], target: number): boolean {
    const rows = matrix.length, cols = matrix[0].length;
    let low = 0, high = rows * cols - 1;
    while (low <= high) {
        const mid = low + Math.floor((high - low) / 2);
        const val = matrix[Math.floor(mid / cols)][mid % cols];
        if (val === target) return true;
        if (val < target) low = mid + 1;
        else high = mid - 1;
    }
    return false;
}
```

### Pattern 3: Find Peak Element — LC 162

A "peak" is an element ≥ its neighbors. **You don't need to compare all neighbors** — follow the direction of ascent: if `nums[mid] < nums[mid + 1]`, a peak is guaranteed to the right; otherwise at mid or left.

```
nums = [1, 2, 3, 1]

mid = 1 (2): 2 < 3 → go right
mid = 2 (3): 3 > 1 → 3 is a peak at index 2 ✓
```

**Python**
```python
def find_peak(nums):
    """LC 162 — a peak element (greater than or equal to neighbors)."""
    low, high = 0, len(nums) - 1
    while low < high:
        mid = low + (high - low) // 2
        if nums[mid] < nums[mid + 1]:
            low = mid + 1    # ascending here → peak is to the right
        else:
            high = mid       # descending here → peak is at mid or left
    return low
```

**C++**
```cpp
int findPeak(const vector<int>& nums) {
    int low = 0, high = (int)nums.size() - 1;
    while (low < high) {
        int mid = low + (high - low) / 2;
        if (nums[mid] < nums[mid + 1]) low = mid + 1;  // ascending → peak right
        else high = mid;                               // descending → peak at mid/left
    }
    return low;
}
```

**TypeScript**
```typescript
function findPeak(nums: number[]): number {
    let low = 0, high = nums.length - 1;
    while (low < high) {
        const mid = low + Math.floor((high - low) / 2);
        if (nums[mid] < nums[mid + 1]) low = mid + 1;  // ascending → peak right
        else high = mid;                               // descending → peak at mid/left
    }
    return low;
}
```

### Pattern 4: Kth Smallest in a Sorted Matrix — LC 378

**Binary search on the value**, not the index. `count_less_equal(x)` counts how many matrix elements are ≤ x (O(n) staircase walk from bottom-left); the predicate "count ≥ k" is monotonic in x.

**Python**
```python
def kth_smallest_in_matrix(matrix, k):
    """LC 378 — kth smallest in a sorted matrix. Binary search on the value."""
    n = len(matrix)

    def count_less_equal(x):
        """Number of elements <= x using the staircase walk (O(n))."""
        count = 0
        row, col = n - 1, 0
        while row >= 0 and col < n:
            if matrix[row][col] <= x:
                count += row + 1
                col += 1
            else:
                row -= 1
        return count

    low, high = matrix[0][0], matrix[n - 1][n - 1]
    while low < high:
        mid = low + (high - low) // 2
        if count_less_equal(mid) >= k:
            high = mid
        else:
            low = mid + 1
    return low
```

**C++**
```cpp
int countLessEqual(const vector<vector<int>>& matrix, int x) {
    // Staircase walk from bottom-left: O(n) count of elements <= x.
    int n = matrix.size();
    int count = 0, row = n - 1, col = 0;
    while (row >= 0 && col < n) {
        if (matrix[row][col] <= x) {
            count += row + 1;
            col++;
        } else {
            row--;
        }
    }
    return count;
}

int kthSmallestInMatrix(const vector<vector<int>>& matrix, int k) {
    int n = matrix.size();
    int low = matrix[0][0], high = matrix[n - 1][n - 1];
    while (low < high) {
        int mid = low + (high - low) / 2;
        if (countLessEqual(matrix, mid) >= k) high = mid;
        else low = mid + 1;
    }
    return low;
}
```

**TypeScript**
```typescript
function countLessEqual(matrix: number[][], x: number): number {
    // Staircase walk from bottom-left: O(n) count of elements <= x.
    const n = matrix.length;
    let count = 0, row = n - 1, col = 0;
    while (row >= 0 && col < n) {
        if (matrix[row][col] <= x) {
            count += row + 1;
            col++;
        } else {
            row--;
        }
    }
    return count;
}

function kthSmallestInMatrix(matrix: number[][], k: number): number {
    const n = matrix.length;
    let low = matrix[0][0], high = matrix[n - 1][n - 1];
    while (low < high) {
        const mid = low + Math.floor((high - low) / 2);
        if (countLessEqual(matrix, mid) >= k) high = mid;
        else low = mid + 1;
    }
    return low;
}
```

### Pattern 5: Koko Eating Bananas — LC 875

**Binary search on the answer**: speed ranges from 1 to max(piles). `hours_needed(speed)` is monotonic — binary search the smallest speed that fits in h hours.

**Python**
```python
def min_eating_speed(piles, h):
    """LC 875 — minimum bananas-per-hour to eat all piles within h hours.

    Binary search the answer on a monotonic predicate.
    """
    def hours_needed(speed):
        return sum((p + speed - 1) // speed for p in piles)

    low, high = 1, max(piles)
    while low < high:
        mid = low + (high - low) // 2
        if hours_needed(mid) <= h:
            high = mid
        else:
            low = mid + 1
    return low
```

**C++**
```cpp
long long hoursNeeded(const vector<int>& piles, int speed) {
    long long hours = 0;
    for (int p : piles) hours += (p + speed - 1) / speed;
    return hours;
}

int minEatingSpeed(const vector<int>& piles, int h) {
    int low = 1, high = *max_element(piles.begin(), piles.end());
    while (low < high) {
        int mid = low + (high - low) / 2;
        if (hoursNeeded(piles, mid) <= h) high = mid;
        else low = mid + 1;
    }
    return low;
}
```

**TypeScript**
```typescript
function hoursNeeded(piles: number[], speed: number): number {
    let hours = 0;
    for (const p of piles) hours += Math.ceil(p / speed);
    return hours;
}

function minEatingSpeed(piles: number[], h: number): number {
    let low = 1, high = Math.max(...piles);
    while (low < high) {
        const mid = low + Math.floor((high - low) / 2);
        if (hoursNeeded(piles, mid) <= h) high = mid;
        else low = mid + 1;
    }
    return low;
}
```

### Pattern 6: Split Array Largest Sum — LC 410

Minimize the largest subarray sum when splitting into k parts. **Binary search the answer**: `can_split(max_sum)` asks "can every part sum to ≤ max_sum with ≤ k parts?" — monotonic in max_sum.

**Python**
```python
def split_array_largest_sum(nums, k):
    """LC 410 — minimize the largest subarray sum when splitting into k parts.

    Binary search the answer: predicate is 'can split into <= k parts with
    every part sum <= x'.
    """
    def can_split(max_sum):
        parts, current = 1, 0
        for x in nums:
            if current + x > max_sum:
                parts += 1
                current = x
            else:
                current += x
        return parts <= k

    low, high = max(nums), sum(nums)
    while low < high:
        mid = low + (high - low) // 2
        if can_split(mid):
            high = mid
        else:
            low = mid + 1
    return low
```

**C++**
```cpp
bool canSplit(const vector<int>& nums, int k, int maxSum) {
    int parts = 1, current = 0;
    for (int x : nums) {
        if (current + x > maxSum) {
            parts++;
            current = x;
        } else {
            current += x;
        }
    }
    return parts <= k;
}

int splitArrayLargestSum(const vector<int>& nums, int k) {
    int low = *max_element(nums.begin(), nums.end());
    long long high = 0;
    for (int x : nums) high += x;
    while (low < high) {
        int mid = low + (high - low) / 2;
        if (canSplit(nums, k, mid)) high = mid;
        else low = mid + 1;
    }
    return low;
}
```

**TypeScript**
```typescript
function canSplit(nums: number[], k: number, maxSum: number): boolean {
    let parts = 1, current = 0;
    for (const x of nums) {
        if (current + x > maxSum) {
            parts++;
            current = x;
        } else {
            current += x;
        }
    }
    return parts <= k;
}

function splitArrayLargestSum(nums: number[], k: number): number {
    let low = Math.max(...nums);
    let high = nums.reduce((a, b) => a + b, 0);
    while (low < high) {
        const mid = low + Math.floor((high - low) / 2);
        if (canSplit(nums, k, mid)) high = mid;
        else low = mid + 1;
    }
    return low;
}
```

### Pattern 7: Median of Two Sorted Arrays — LC 4

Binary search the **cut position** in the smaller array. The cut splits both arrays into left/right halves; a valid cut has `max(lefts) ≤ min(rights)`. O(log(min(m, n))).

**Python**
```python
def find_median_sorted_arrays(a, b):
    """LC 4 — median of two sorted arrays. O(log(min(m, n)))."""
    if len(a) > len(b):
        a, b = b, a
    m, n = len(a), len(b)
    total_left = (m + n + 1) // 2
    low, high = 0, m
    while low <= high:
        i = low + (high - low) // 2   # cut in a
        j = total_left - i            # cut in b
        a_left = a[i - 1] if i > 0 else float('-inf')
        a_right = a[i] if i < m else float('inf')
        b_left = b[j - 1] if j > 0 else float('-inf')
        b_right = b[j] if j < n else float('inf')

        if a_left <= b_right and b_left <= a_right:
            if (m + n) % 2 == 1:
                return max(a_left, b_left)
            return (max(a_left, b_left) + min(a_right, b_right)) / 2
        if a_left > b_right:
            high = i - 1              # a is too big → cut further left in a
        else:
            low = i + 1
    return -1.0
```

**C++**
```cpp
double findMedianSortedArrays(const vector<int>& a, const vector<int>& b) {
    // Binary search the cut on the smaller array. O(log(min(m, n))).
    const vector<int>& A = a.size() <= b.size() ? a : b;
    const vector<int>& B = a.size() <= b.size() ? b : a;
    int m = A.size(), n = B.size();
    int totalLeft = (m + n + 1) / 2;
    int low = 0, high = m;
    while (low <= high) {
        int i = low + (high - low) / 2;   // cut in A
        int j = totalLeft - i;            // cut in B
        int aLeft = i > 0 ? A[i - 1] : INT_MIN;
        int aRight = i < m ? A[i] : INT_MAX;
        int bLeft = j > 0 ? B[j - 1] : INT_MIN;
        int bRight = j < n ? B[j] : INT_MAX;

        if (aLeft <= bRight && bLeft <= aRight) {
            if ((m + n) % 2 == 1) return max(aLeft, bLeft);
            return (max(aLeft, bLeft) + min(aRight, bRight)) / 2.0;
        }
        if (aLeft > bRight) high = i - 1;  // A too big → cut left in A
        else low = i + 1;
    }
    return -1.0;
}
```

**TypeScript**
```typescript
function findMedianSortedArrays(a: number[], b: number[]): number {
    // Binary search the cut on the smaller array. O(log(min(m, n))).
    const A = a.length <= b.length ? a : b;
    const B = a.length <= b.length ? b : a;
    const m = A.length, n = B.length;
    const totalLeft = Math.floor((m + n + 1) / 2);
    let low = 0, high = m;
    while (low <= high) {
        const i = low + Math.floor((high - low) / 2);  // cut in A
        const j = totalLeft - i;                        // cut in B
        const aLeft = i > 0 ? A[i - 1] : -Infinity;
        const aRight = i < m ? A[i] : Infinity;
        const bLeft = j > 0 ? B[j - 1] : -Infinity;
        const bRight = j < n ? B[j] : Infinity;

        if (aLeft <= bRight && bLeft <= aRight) {
            if ((m + n) % 2 === 1) return Math.max(aLeft, bLeft);
            return (Math.max(aLeft, bLeft) + Math.min(aRight, bRight)) / 2;
        }
        if (aLeft > bRight) high = i - 1;  // A too big → cut left in A
        else low = i + 1;
    }
    return -1;
}
```

---

## Time & Space Complexity

Let **n** = size of the search space.

| Operation | Time | Space |
|-----------|------|-------|
| Classic search | O(log n) | O(1) |
| Lower / upper bound | O(log n) | O(1) |
| Search rotated | O(log n) | O(1) |
| Search 2D matrix | O(log(m·n)) | O(1) |
| Find peak | O(log n) | O(1) |
| Kth smallest in matrix | O(n log(max-min)) | O(1) |
| Koko eating speed | O(n log max(piles)) | O(1) |
| Split array largest sum | O(n log(sum)) | O(1) |
| Median of two arrays | O(log(min(m, n))) | O(1) |

**Why log n is so powerful:** log₂(10⁹) ≈ 30 — binary search examines 30 elements out of a billion. Every "reduce the problem by half" loop is O(log n), even when the halving is on an answer space rather than an array.

---

## Quick Reference

### When to reach for binary search
- **Sorted array** + lookup → O(log n) search, lower/upper bound
- **Rotated sorted** array → the two-sorted-halves trick (LC 33, 81, 153)
- **"Find the minimum/maximum x such that..."** → binary search the answer if `check(x)` is monotonic
- **2D sorted** structures → flatten mentally (LC 74) or count-less-equal (LC 378)
- **Peak finding** on an unsorted-but-unimodal array → follow the ascent (LC 162)

### How to spot "binary search on answers"
- The problem asks for a **minimum/maximum** that satisfies a constraint
- You can write `check(x)` that returns true/false
- `check(x)` is **monotonic**: once true, always true (or vice versa)
- Direct simulation is too slow (e.g., trying every speed)

### Common mistakes
1. **`(low + high) // 2` overflow** — always `low + (high - low) // 2`
2. **Infinite loop with `low = mid`** — use upper-mid `(low + high + 1) // 2`
3. **Wrong loop condition** — `low <= high` for exact-index, `low < high` for first-true
4. **Searching an unsorted array** — binary search requires monotonicity; verify first
5. **Not proving monotonicity** of `check(x)` before binary searching the answer
6. **Off-by-one in lower_bound** — `<=` vs `<` changes the whole result

### Problems by difficulty

**Easy**: Binary Search (704), First Bad Version (278), Search Insert Position (35), Guess Number Higher or Lower (374)

**Medium**: Search in Rotated Sorted Array (33), Find Peak Element (162), Search a 2D Matrix (74), Kth Smallest Element in a Sorted Matrix (378), Koko Eating Bananas (875), Capacity to Ship Packages (1011)

**Hard**: Median of Two Sorted Arrays (4), Split Array Largest Sum (410), Find Minimum in Rotated Sorted Array II (154), Maximum Profit in Job Scheduling (1235)

---

## Interview Q&A

**Q1: Why does binary search need a sorted array?**
Binary search discards half the search space based on one comparison — `nums[mid] < target` means *every* element left of mid is also too small, which is only true if the array is sorted. Without monotonicity, a single comparison tells you nothing about the rest of the array.

**Q2: What is the difference between `low <= high` and `low < high`?**
`low <= high` keeps mid *inside* the range and is used when you may return mid directly (exact search). `low < high` narrows to a single candidate and is used for "first true" problems — you never return mid, you return `low` after the loop. Mixing them up is the #1 source of off-by-one bugs.

**Q3: When would you use `low = mid + 1` vs `low = mid`?**
`low = mid + 1` when mid is provably not the answer (e.g., `nums[mid] < target`). `low = mid` only when mid could be the answer and you're searching for the *last* true — in that case use upper-mid `(low + high + 1) // 2` or you'll infinite-loop.

**Q4: How do you decide whether a problem is "binary search on answers"?**
Three tells: (1) it asks for a min/max value satisfying a constraint, (2) you can write a `check(x)` predicate, (3) the predicate is monotonic. Koko's bananas, ship capacity, split array — all share this shape. The insight is that the *search space* is the answer range, not the input array.

**Q5: What is the staircase walk in a sorted matrix?**
Start bottom-left; if the current cell ≤ x, then every cell above it in the column is also ≤ x, so add the whole column segment and move right; otherwise move up. O(n) per count for an n×n matrix — this is what makes value-binary-search on a matrix fast.

**Q6: How does rotated-array search handle the two halves?**
At each step, at least one half is fully sorted (pivot splits the array). Check whether target lies within the sorted half's bounds — if yes, search there; if no, search the other half. The `nums[low] <= nums[mid]` test identifies which half is sorted.

**Q7: Why is median-of-two-sorted-arrays O(log(min(m,n))) instead of O(log(m+n))?**
You binary search the cut in the *smaller* array; the cut in the larger array is determined by `totalLeft - i`. The search space is the smaller array's length, hence log(min(m, n)). Each step checks whether the cut is valid via the max-left/right-min comparison.

**Q8: Can you binary search floating-point answers?**
Yes — for continuous values, loop on `high - low > eps` (e.g., 1e-7) instead of integer bounds. Square-root, water-flow, and geometry problems often binary search floats. The predicate still must be monotonic.

**Q9: What if the array has duplicates?**
Classic search still works but the "sorted half" test in rotated search degrades (`nums[low] == nums[mid] == nums[high]` breaks the comparison) — LC 81 handles it by shrinking the range. Lower/upper bound handle duplicates naturally and are the right tool for counting.

**Q10: How do you find the first and last occurrence of a target?**
`lower_bound(target)` gives the first; `upper_bound(target) - 1` gives the last. Two O(log n) calls — that's the entire LC 34 solution. Never scan linearly for boundaries when bounds exist.

---

## Implementations

Full implementations available in:
- **Python**: `binary-search/binary_search.py`
- **C++**: `binary-search/binary_search.cpp`
- **TypeScript**: `binary-search/binary_search.ts`

### Running Python
```bash
python3 binary-search/binary_search.py
```

### Running C++
```bash
g++ -std=c++17 -Wall -o binary_search binary-search/binary_search.cpp
./binary_search
```
Note: The C++ file includes all necessary headers (`<iostream>`, `<string>`, `<vector>`, `<algorithm>`, `<climits>`).

### Running TypeScript
```bash
npx ts-node binary-search/binary_search.ts
# Or compile first:
tsc --strict binary-search/binary_search.ts
node binary_search.js
```

---

*Last Updated: August 2026*
