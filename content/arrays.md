# Arrays — Complete Interview Guide

## Table of Contents
1. [What is an Array?](#what-is-an-array)
2. [Memory Layout & Indexing](#memory-layout--indexing)
3. [Static vs Dynamic Arrays](#static-vs-dynamic-arrays)
4. [Array vs Linked List](#array-vs-linked-list)
5. [Core Operations](#core-operations)
6. [In-Place Techniques](#in-place-techniques)
7. [Two Pointers](#two-pointers)
8. [Sliding Window](#sliding-window)
9. [Prefix Sums](#prefix-sums)
10. [Kadane's Algorithm](#kadanes-algorithm)
11. [Binary Search Variations](#binary-search-variations)
12. [Quickselect](#quickselect)
13. [2D Arrays (Matrices)](#2d-arrays-matrices)
14. [Common Patterns & Problems](#common-patterns--problems)
15. [Time & Space Complexity](#time--space-complexity)
16. [Quick Reference](#quick-reference)
17. [Interview Q&A](#interview-q--a)
18. [Implementations](#implementations)

---

## What is an Array?

An **array** is a linear data structure that stores elements in **contiguous (side-by-side) memory locations**, accessed by a numeric **index**. It is the most fundamental data structure in interviews — and the base layer underneath strings, hash tables, heaps, and dynamic programming tables.

```mermaid
flowchart LR
    A["10"] --- B["20"] --- C["30"] --- D["40"] --- E["50"]
```

This represents `arr = [10, 20, 30, 40, 50]` — five elements, one block of memory.

**Why it matters in interviews:**
- **O(1) random access** — the array's superpower; the CPU computes the address of any element with one arithmetic operation
- Insertions/deletions in the middle are **O(n)** — elements must shift
- Most "easy/medium" interview problems are array problems: two pointers, sliding window, prefix sums, binary search
- **Cache locality** — contiguous memory makes array traversal dramatically faster than pointer-chasing structures, even when big-O is the same

### Key Properties

| Property | Description |
|----------|-------------|
| **Contiguous memory** | Elements live in adjacent addresses |
| **Fixed element size** | Every element occupies the same number of bytes |
| **Zero-based indexing** (most languages) | First element is at index 0 |
| **Homogeneous** (C++/Java) | One element type per array |
| **Heterogeneous** (Python/JS) | Lists can mix types — still index-based |

---

## Memory Layout & Indexing

### How Indexing Works

Because elements are contiguous and equally sized, the address of any element is computed in constant time:

```
address(arr[i]) = base_address + i × element_size
```

Example: a C++ `int` array starting at address `0x1000` (4 bytes per int):

| Index | Value | Address |
|-------|-------|---------|
| 0 | 10 | 0x1000 |
| 1 | 20 | 0x1004 |
| 2 | 30 | 0x1008 |
| 3 | 40 | 0x100C |
| 4 | 50 | 0x1010 |

`arr[3]` → `0x1000 + 3 × 4 = 0x100C`. One multiply, one add — no traversal. This is **why access is O(1)** regardless of array size.

### Bounds Checking

| Language | Out-of-bounds access |
|----------|---------------------|
| **C++** | **Undefined behavior** — reads/writes random memory (a classic security bug) |
| **Python** | Raises `IndexError` (negative indices allowed: `arr[-1]` is the last element) |
| **TypeScript/JS** | Returns `undefined` silently (or `undefined` with `at()`, which supports negatives) |

```mermaid
flowchart TD
    Valid["arr[i] with 0 ≤ i < n"] --> O1["✅ O(1) safe access"]
    Invalid["arr[i] with i ≥ n or i < -n"] --> Bad["❌ UB / IndexError / undefined"]
```

### Negative Indices (Python/JS `at()`)

```mermaid
flowchart LR
    A["10<br/>arr[0]<br/>arr[-5]"] --- B["20<br/>arr[1]<br/>arr[-4]"] --- C["30<br/>arr[2]<br/>arr[-3]"] --- D["40<br/>arr[3]<br/>arr[-2]"] --- E["50<br/>arr[4]<br/>arr[-1]"]
```

---

## Static vs Dynamic Arrays

### Static Arrays

Size fixed at creation (C++ raw arrays, `std::array`). Cannot grow. Excellent when the maximum size is known upfront.

### Dynamic Arrays

Auto-resize when full (`std::vector`, Python `list`, JS `Array`). When capacity is exhausted, they allocate a **larger** block (typically 1.5×–2×), **copy** everything over, and free the old block.

```mermaid
flowchart TD
    subgraph Before["Capacity 4, full — appending 5th element"]
        direction LR
        B1["10"] --- B2["20"] --- B3["30"] --- B4["40"]
    end
    Before ~~~ After
    subgraph After["Allocate capacity 8, copy, then append"]
        direction LR
        A1["10"] --- A2["20"] --- A3["30"] --- A4["40"] --- A5["50"] --- A6["free"] --- A7["free"] --- A8["free"]
    end
```

### Amortized O(1) Append

A single append may cost O(n) (the resize), but appends are so rarely resizes that the **average cost per append is O(1)**:

- Doubling capacity each time → total copy work over n appends is `1 + 2 + 4 + ... + n/2 + n < 2n` → **O(n) total, O(1) amortized**

| Structure | Language | Fixed size? | Growth strategy |
|-----------|----------|-------------|-----------------|
| `int arr[10]`, `std::array` | C++ | ✅ Yes | — |
| `std::vector` | C++ | ❌ No | ~1.5×–2× growth |
| `list` | Python | ❌ No | ~1.125× growth (tight) |
| `Array` | TypeScript/JS | ❌ No | Engine-specific (V8: ~1.5× + slack) |

> **Interview trap**: "vector push_back is O(1)" — say **amortized O(1)**, worst case O(n) on resize.

---

## Array vs Linked List

| Operation | Array | Linked List |
|-----------|-------|-------------|
| Access by index | **O(1)** | O(n) |
| Search (unsorted) | O(n) | O(n) |
| Insert/delete at end | O(1) amortized | O(1) with tail pointer |
| Insert/delete at front | O(n) — shift everything | **O(1)** |
| Insert/delete in middle | O(n) — shift | O(1) once you're at the node |
| Memory overhead | None (data only) | O(n) pointer overhead |
| Cache locality | **Excellent** (contiguous) | Poor (scattered nodes) |
| Memory fragmentation | Needs one big block | Uses whatever's free |

**Rule of thumb:** default to arrays. Use linked lists only when you need O(1) insert/delete at positions you already hold pointers to (queues, LRU caches, adjacency lists).

---

## Core Operations

### Access — O(1)

**Python**
```python
arr = [10, 20, 30, 40, 50]
print(arr[0])   # 10
print(arr[-1])  # 50 (negative index)
print(arr[1:4]) # [20, 30, 40] (slice — makes a copy)
```

**C++**
```cpp
#include <iostream>
#include <vector>

int main() {
    std::vector<int> arr = {10, 20, 30, 40, 50};
    std::cout << arr[0] << "\n";   // 10 — no bounds check (UB if out of range)
    std::cout << arr.at(0) << "\n"; // 10 — throws std::out_of_range if invalid
    std::cout << arr.back() << "\n"; // 50
}
```

**TypeScript**
```typescript
const arr = [10, 20, 30, 40, 50];
console.log(arr[0]);   // 10
console.log(arr.at(-1)); // 50 (at() supports negatives)
console.log(arr.slice(1, 4)); // [20, 30, 40] (copy)
```

### Insert at Index — O(n)

Inserting in the middle requires shifting every element after the index to the right:

```mermaid
flowchart TD
    subgraph Insert["Insert 99 at index 2 — elements shift right"]
        direction LR
        A1["10"] --- A2["20"] --- A3["30"] --- A4["40"] --- A5["50"]
    end
    Insert ~~~ Result
    subgraph Result["After"]
        direction LR
        B1["10"] --- B2["20"] --- B3["99"] --- B4["30"] --- B5["40"] --- B6["50"]
    end
```

**Python**
```python
def insert_at(nums, index, value):
    nums.append(None)              # grow by one slot
    for i in range(len(nums) - 1, index, -1):
        nums[i] = nums[i - 1]      # shift right
    nums[index] = value
    return nums
```

**C++**
```cpp
#include <vector>

std::vector<int> insertAt(std::vector<int> nums, int index, int value) {
    nums.push_back(0);                      // grow by one slot
    for (int i = (int)nums.size() - 1; i > index; i--) {
        nums[i] = nums[i - 1];              // shift right
    }
    nums[index] = value;
    return nums;
}
```

**TypeScript**
```typescript
function insertAt(nums: number[], index: number, value: number): number[] {
    nums.push(0);                       // grow by one slot
    for (let i = nums.length - 1; i > index; i--) {
        nums[i] = nums[i - 1];          // shift right
    }
    nums[index] = value;
    return nums;
}
```

### Delete from Index — O(n)

Deleting requires shifting every element after the index to the left:

**Python**
```python
def delete_at(nums, index):
    for i in range(index, len(nums) - 1):
        nums[i] = nums[i + 1]       # shift left
    nums.pop()
    return nums
```

**C++**
```cpp
#include <vector>

std::vector<int> deleteAt(std::vector<int> nums, int index) {
    for (int i = index; i < (int)nums.size() - 1; i++) {
        nums[i] = nums[i + 1];       // shift left
    }
    nums.pop_back();
    return nums;
}
```

**TypeScript**
```typescript
function deleteAt(nums: number[], index: number): number[] {
    for (let i = index; i < nums.length - 1; i++) {
        nums[i] = nums[i + 1];       // shift left
    }
    nums.pop();
    return nums;
}
```

### Operations Complexity Summary

| Operation | Time | Notes |
|-----------|------|-------|
| Access `arr[i]` | O(1) | Address arithmetic |
| Search (unsorted) | O(n) | Linear scan |
| Search (sorted) | O(log n) | Binary search |
| Append at end | O(1) amortized | O(n) on resize |
| Insert at index | O(n) | Shift right |
| Delete at index | O(n) | Shift left |
| Update `arr[i] = x` | O(1) | |

---

## In-Place Techniques

Interviews love **O(1) extra space** solutions. These building blocks show up everywhere.

### Reverse — Two Pointers Swap

Swap ends, move inward, stop when pointers cross.

**Python**
```python
def reverse_array(nums, start=0, end=None):
    if end is None:
        end = len(nums) - 1
    while start < end:
        nums[start], nums[end] = nums[end], nums[start]
        start += 1
        end -= 1
    return nums
```

**C++**
```cpp
#include <vector>
#include <algorithm>

void reverseArray(std::vector<int>& nums, int start = 0, int end = -1) {
    if (end == -1) end = (int)nums.size() - 1;
    while (start < end) {
        std::swap(nums[start], nums[end]);
        start++;
        end--;
    }
}
```

**TypeScript**
```typescript
function reverseArray(nums: number[], start = 0, end = nums.length - 1): number[] {
    while (start < end) {
        [nums[start], nums[end]] = [nums[end], nums[start]];
        start++;
        end--;
    }
    return nums;
}
```

### Rotate — The Reversal Algorithm

Rotate right by `k` positions **in O(n) time and O(1) space** with three reversals:

```mermaid
flowchart TD
    subgraph Step0["Original — rotate right by k=3"]
        direction LR
        A1["1"] --- A2["2"] --- A3["3"] --- A4["4"] --- A5["5"] --- A6["6"] --- A7["7"]
    end
    Step0 ~~~ Step1
    subgraph Step1["1. Reverse the whole array"]
        direction LR
        B1["7"] --- B2["6"] --- B3["5"] --- B4["4"] --- B5["3"] --- B6["2"] --- B7["1"]
    end
    Step1 ~~~ Step2
    subgraph Step2["2. Reverse the first k=3"]
        direction LR
        C1["5"] --- C2["6"] --- C3["7"] --- C4["4"] --- C5["3"] --- C6["2"] --- C7["1"]
    end
    Step2 ~~~ Step3
    subgraph Step3["3. Reverse the rest — done"]
        direction LR
        D1["5"] --- D2["6"] --- D3["7"] --- D4["1"] --- D5["2"] --- D6["3"] --- D7["4"]
    end
```

**Python**
```python
def rotate(nums, k):
    """Rotate nums to the right by k, in place."""
    n = len(nums)
    k %= n                    # k can exceed n
    reverse_array(nums, 0, n - 1)
    reverse_array(nums, 0, k - 1)
    reverse_array(nums, k, n - 1)
    return nums
```

**C++**
```cpp
#include <vector>

void rotate(std::vector<int>& nums, int k) {
    int n = (int)nums.size();
    k %= n;                   // k can exceed n
    reverseArray(nums, 0, n - 1);
    reverseArray(nums, 0, k - 1);
    reverseArray(nums, k, n - 1);
}
```

**TypeScript**
```typescript
function rotate(nums: number[], k: number): number[] {
    const n = nums.length;
    k %= n;                   // k can exceed n
    reverseArray(nums, 0, n - 1);
    reverseArray(nums, 0, k - 1);
    reverseArray(nums, k, n - 1);
    return nums;
}
```

> **Trap**: forgetting `k %= n` — with `k ≥ n` the loops read out of bounds.

---

## Two Pointers

The single most common array technique. Two indices move through the array according to a rule, turning nested O(n²) scans into single O(n) passes.

### Pattern 1: Opposite Ends (converging)

Start `left` at 0, `right` at n-1, move them toward each other.

```mermaid
flowchart LR
    L(("left")) --> A["1"]
    A --- B["3"]
    B --- C["5"]
    C --- D["7"]
    D --> R(("right"))
```

Works when the array is **sorted** (or the answer has a monotonic property): if the pair sum is too small, only increasing `left` can help; too big, only decreasing `right`.

**Two Sum on a sorted array** — returns 1-based indices:

**Python**
```python
def two_sum_sorted(numbers, target):
    left, right = 0, len(numbers) - 1
    while left < right:
        s = numbers[left] + numbers[right]
        if s == target:
            return [left + 1, right + 1]
        elif s < target:
            left += 1          # need a bigger sum
        else:
            right -= 1         # need a smaller sum
    return []
```

**C++**
```cpp
#include <vector>

std::vector<int> twoSumSorted(const std::vector<int>& numbers, int target) {
    int left = 0, right = (int)numbers.size() - 1;
    while (left < right) {
        int s = numbers[left] + numbers[right];
        if (s == target) return {left + 1, right + 1};
        else if (s < target) left++;    // need a bigger sum
        else right--;                   // need a smaller sum
    }
    return {};
}
```

**TypeScript**
```typescript
function twoSumSorted(numbers: number[], target: number): number[] {
    let left = 0, right = numbers.length - 1;
    while (left < right) {
        const s = numbers[left] + numbers[right];
        if (s === target) return [left + 1, right + 1];
        else if (s < target) left++;    // need a bigger sum
        else right--;                   // need a smaller sum
    }
    return [];
}
```

**Unsorted input?** Either sort first (O(n log n), indices get scrambled) or use a hash map — see [Common Patterns](#common-patterns--problems).

### Pattern 2: Same Direction (slow/fast / reader-writer)

`fast` scans every element; `slow` marks the boundary of the "kept" region. This is **in-place filtering**.

**Remove duplicates from a sorted array** — returns the new length:

**Python**
```python
def remove_duplicates_sorted(nums):
    if not nums:
        return 0
    slow = 0
    for fast in range(1, len(nums)):
        if nums[fast] != nums[slow]:
            slow += 1
            nums[slow] = nums[fast]
    return slow + 1
```

**C++**
```cpp
#include <vector>

int removeDuplicatesSorted(std::vector<int>& nums) {
    if (nums.empty()) return 0;
    int slow = 0;
    for (int fast = 1; fast < (int)nums.size(); fast++) {
        if (nums[fast] != nums[slow]) {
            slow++;
            nums[slow] = nums[fast];
        }
    }
    return slow + 1;
}
```

**TypeScript**
```typescript
function removeDuplicatesSorted(nums: number[]): number {
    if (nums.length === 0) return 0;
    let slow = 0;
    for (let fast = 1; fast < nums.length; fast++) {
        if (nums[fast] !== nums[slow]) {
            slow++;
            nums[slow] = nums[fast];
        }
    }
    return slow + 1;
}
```

**Move zeroes to the end** (preserving order of non-zeroes):

**Python**
```python
def move_zeroes(nums):
    slow = 0                       # next slot for a non-zero
    for fast in range(len(nums)):
        if nums[fast] != 0:
            nums[slow], nums[fast] = nums[fast], nums[slow]
            slow += 1
    return nums
```

**C++**
```cpp
#include <vector>
#include <algorithm>

void moveZeroes(std::vector<int>& nums) {
    int slow = 0;                  // next slot for a non-zero
    for (int fast = 0; fast < (int)nums.size(); fast++) {
        if (nums[fast] != 0) {
            std::swap(nums[slow], nums[fast]);
            slow++;
        }
    }
}
```

**TypeScript**
```typescript
function moveZeroes(nums: number[]): number[] {
    let slow = 0;                  // next slot for a non-zero
    for (let fast = 0; fast < nums.length; fast++) {
        if (nums[fast] !== 0) {
            [nums[slow], nums[fast]] = [nums[fast], nums[slow]];
            slow++;
        }
    }
    return nums;
}
```

### The ❌/✅ of In-Place Filtering

❌ **Bad — O(n²) and buggy** (skips elements after removal):
```python
for x in nums:
    if x == 0:
        nums.remove(x)   # shifts everything AND skips the next element
```

✅ **Good — O(n), stable, in-place:** the slow/fast compaction above.

---

## Sliding Window

For problems about **contiguous subarrays or substrings**, a window `[left..right]` slides across the array. Instead of recomputing each window from scratch (O(n·k)), you **add the entering element, remove the leaving element** — O(n) total.

```mermaid
flowchart LR
    subgraph Window1["window = [3, 1, 4] sum 8"]
        direction LR
        A1["2"] --- B1["3"] --- C1["1"] --- D1["4"] --- E1["5"]
    end
    Window1 ~~~ Window2
    subgraph Window2["slide right — drop 2, add 5 → sum 13"]
        direction LR
        A2["2"] --- B2["3"] --- C2["1"] --- D2["4"] --- E2["5"]
    end
```

### Fixed-Size Window — Maximum Sum of Subarray of Size k

**Python**
```python
def max_sum_window_k(nums, k):
    window = sum(nums[:k])        # first window
    best = window
    for i in range(k, len(nums)):
        window += nums[i] - nums[i - k]   # add entering, remove leaving
        best = max(best, window)
    return best
```

**C++**
```cpp
#include <vector>
#include <climits>

long long maxSumWindowK(const std::vector<int>& nums, int k) {
    long long window = 0;
    for (int i = 0; i < k; i++) window += nums[i];   // first window
    long long best = window;
    for (int i = k; i < (int)nums.size(); i++) {
        window += nums[i] - nums[i - k];   // add entering, remove leaving
        best = std::max(best, window);
    }
    return best;
}
```

**TypeScript**
```typescript
function maxSumWindowK(nums: number[], k: number): number {
    let window = 0;
    for (let i = 0; i < k; i++) window += nums[i];   // first window
    let best = window;
    for (let i = k; i < nums.length; i++) {
        window += nums[i] - nums[i - k];   // add entering, remove leaving
        best = Math.max(best, window);
    }
    return best;
}
```

### Variable-Size Window — Shrink/Expand

When the window size isn't fixed, expand `right` each step, and **shrink `left` while the window is invalid** (or while it can be improved).

**Longest substring without repeating characters:**

**Python**
```python
def longest_unique_substring(s):
    last_seen = {}               # char → most recent index
    start = 0                    # left edge of window
    best = 0
    for i, ch in enumerate(s):
        if ch in last_seen and last_seen[ch] >= start:
            start = last_seen[ch] + 1    # jump past the duplicate
        last_seen[ch] = i
        best = max(best, i - start + 1)
    return best
```

**C++**
```cpp
#include <string>
#include <vector>

int longestUniqueSubstring(const std::string& s) {
    std::vector<int> lastSeen(256, -1);     // char → most recent index
    int start = 0;                          // left edge of window
    int best = 0;
    for (int i = 0; i < (int)s.size(); i++) {
        unsigned char ch = (unsigned char)s[i];
        if (lastSeen[ch] >= start) {
            start = lastSeen[ch] + 1;       // jump past the duplicate
        }
        lastSeen[ch] = i;
        best = std::max(best, i - start + 1);
    }
    return best;
}
```

**TypeScript**
```typescript
function longestUniqueSubstring(s: string): number {
    const lastSeen = new Map<string, number>();  // char → most recent index
    let start = 0;                               // left edge of window
    let best = 0;
    for (let i = 0; i < s.length; i++) {
        const ch = s[i];
        const seen = lastSeen.get(ch);
        if (seen !== undefined && seen >= start) {
            start = seen + 1;                    // jump past the duplicate
        }
        lastSeen.set(ch, i);
        best = Math.max(best, i - start + 1);
    }
    return best;
}
```

**Smallest subarray with sum ≥ target** (positive numbers only — monotonicity is what makes shrinking valid):

**Python**
```python
def min_subarray_len(target, nums):
    left = 0
    total = 0
    best = float('inf')
    for right in range(len(nums)):
        total += nums[right]
        while total >= target:                 # shrink while still valid
            best = min(best, right - left + 1)
            total -= nums[left]
            left += 1
    return 0 if best == float('inf') else best
```

**C++**
```cpp
#include <vector>
#include <climits>

int minSubarrayLen(int target, const std::vector<int>& nums) {
    int left = 0;
    long long total = 0;
    int best = INT_MAX;
    for (int right = 0; right < (int)nums.size(); right++) {
        total += nums[right];
        while (total >= target) {              // shrink while still valid
            best = std::min(best, right - left + 1);
            total -= nums[left];
            left++;
        }
    }
    return best == INT_MAX ? 0 : best;
}
```

**TypeScript**
```typescript
function minSubarrayLen(target: number, nums: number[]): number {
    let left = 0;
    let total = 0;
    let best = Infinity;
    for (let right = 0; right < nums.length; right++) {
        total += nums[right];
        while (total >= target) {              // shrink while still valid
            best = Math.min(best, right - left + 1);
            total -= nums[left];
            left++;
        }
    }
    return best === Infinity ? 0 : best;
}
```

> **When sliding window fails**: it relies on monotonicity. With **negative numbers** in the array, growing the window can *decrease* the sum, so shrinking heuristics break — fall back to prefix sums + hash map.

### Window Template

```
left = 0
for right in 0..n-1:
    add arr[right] to window state
    while window is invalid (or can shrink):
        remove arr[left] from window state
        left += 1
    update best using the current window
```

---

## Prefix Sums

A **prefix sum array** precomputes cumulative sums so any range sum is answered in O(1). Trade O(n) space for O(1) queries.

```mermaid
flowchart TD
    subgraph Nums["nums"]
        direction LR
        A1["2"] --- A2["4"] --- A3["1"] --- A4["3"] --- A5["6"]
    end
    Nums ~~~ Prefix
    subgraph Prefix["prefix  (prefix[i] = sum of nums[0..i-1], prefix[0] = 0)"]
        direction LR
        B1["0"] --- B2["2"] --- B3["6"] --- B4["7"] --- B5["10"] --- B6["16"]
    end
```

### Build + Range Sum

**Python**
```python
def prefix_sums(nums):
    prefix = [0] * (len(nums) + 1)
    for i, num in enumerate(nums):
        prefix[i + 1] = prefix[i] + num
    return prefix

def range_sum(prefix, left, right):
    """Sum of nums[left..right] inclusive."""
    return prefix[right + 1] - prefix[left]
```

**C++**
```cpp
#include <vector>

std::vector<long long> prefixSums(const std::vector<int>& nums) {
    std::vector<long long> prefix(nums.size() + 1, 0);
    for (int i = 0; i < (int)nums.size(); i++) {
        prefix[i + 1] = prefix[i] + nums[i];
    }
    return prefix;
}

long long rangeSum(const std::vector<long long>& prefix, int left, int right) {
    // Sum of nums[left..right] inclusive.
    return prefix[right + 1] - prefix[left];
}
```

**TypeScript**
```typescript
function prefixSums(nums: number[]): number[] {
    const prefix = new Array<number>(nums.length + 1).fill(0);
    for (let i = 0; i < nums.length; i++) {
        prefix[i + 1] = prefix[i] + nums[i];
    }
    return prefix;
}

function rangeSum(prefix: number[], left: number, right: number): number {
    // Sum of nums[left..right] inclusive.
    return prefix[right + 1] - prefix[left];
}
```

`sum(2..4) = prefix[5] - prefix[2] = 10 - 6 = 4` → `1 + 3 = 4` ✓

### Subarray Sum Equals K — Prefix Sums + Hash Map

Key insight: `sum(i..j) = prefix[j] - prefix[i-1]`. So `sum(i..j) = k` ⟺ `prefix[i-1] = prefix[j] - k`. Count earlier prefixes equal to `current - k`. **Works with negative numbers** (where sliding window fails).

**Python**
```python
def subarray_sum_k(nums, k):
    count = 0
    prefix = 0
    seen = {0: 1}                        # empty prefix — handles sums starting at index 0
    for num in nums:
        prefix += num
        count += seen.get(prefix - k, 0)
        seen[prefix] = seen.get(prefix, 0) + 1
    return count
```

**C++**
```cpp
#include <vector>
#include <unordered_map>

int subarraySumK(const std::vector<int>& nums, int k) {
    int count = 0;
    long long prefix = 0;
    std::unordered_map<long long, int> seen;
    seen[0] = 1;                         // empty prefix — handles sums starting at index 0
    for (int num : nums) {
        prefix += num;
        auto it = seen.find(prefix - k);
        if (it != seen.end()) count += it->second;
        seen[prefix]++;
    }
    return count;
}
```

**TypeScript**
```typescript
function subarraySumK(nums: number[], k: number): number {
    let count = 0;
    let prefix = 0;
    const seen = new Map<number, number>();
    seen.set(0, 1);                      // empty prefix — handles sums starting at index 0
    for (const num of nums) {
        prefix += num;
        count += seen.get(prefix - k) ?? 0;
        seen.set(prefix, (seen.get(prefix) ?? 0) + 1);
    }
    return count;
}
```

> **Trap**: seeding `seen = {0: 1}` is what counts subarrays that start at index 0. Forget it and you'll fail `nums = [1, 1, 1], k = 2`.

---

## Kadane's Algorithm

**Maximum subarray sum** in O(n) time, O(1) space. At each index, the best subarray *ending here* is either the element alone or the previous best plus the element:

```
best_ending_here = max(num, best_ending_here + num)
```

If the running sum goes negative, it can only hurt whatever follows — drop it and restart.

### Walkthrough: `[-2, 1, -3, 4, -1, 2, 1, -5, 4]`

| i | num | best ending here | global best |
|---|-----|------------------|-------------|
| 0 | -2 | -2 | -2 |
| 1 | 1 | max(1, -2+1) = **1** | 1 |
| 2 | -3 | max(-3, 1-3) = -2 | 1 |
| 3 | 4 | max(4, -2+4) = **4** | 4 |
| 4 | -1 | max(-1, 4-1) = 3 | 4 |
| 5 | 2 | max(2, 3+2) = 5 | 5 |
| 6 | 1 | max(1, 5+1) = **6** | **6** |
| 7 | -5 | max(-5, 6-5) = 1 | 6 |
| 8 | 4 | max(4, 1+4) = 5 | 6 |

Answer: **6** — the subarray `[4, -1, 2, 1]`.

**Python**
```python
def max_subarray(nums):
    best = current = nums[0]
    for num in nums[1:]:
        current = max(num, current + num)   # extend or restart
        best = max(best, current)
    return best
```

**C++**
```cpp
#include <vector>
#include <climits>

int maxSubarray(const std::vector<int>& nums) {
    int best = nums[0], current = nums[0];
    for (int i = 1; i < (int)nums.size(); i++) {
        current = std::max(nums[i], current + nums[i]);   // extend or restart
        best = std::max(best, current);
    }
    return best;
}
```

**TypeScript**
```typescript
function maxSubarray(nums: number[]): number {
    let best = nums[0], current = nums[0];
    for (let i = 1; i < nums.length; i++) {
        current = Math.max(nums[i], current + nums[i]);   // extend or restart
        best = Math.max(best, current);
    }
    return best;
}
```

> **Trap**: initializing `best = 0` fails all-negative arrays like `[-3, -1, -2]` (correct answer -1). Initialize with `nums[0]`.

---

## Binary Search Variations

Binary search finds a target in **O(log n)** — but only when the search space is **monotonic** (sorted array, or a predicate that flips once). Interviews test the variations, and 90% of bugs are **off-by-one** and **overflow**.

### Classic Binary Search

**Python**
```python
def binary_search(nums, target):
    lo, hi = 0, len(nums) - 1
    while lo <= hi:                       # note: <= because hi is inclusive
        mid = (lo + hi) // 2
        if nums[mid] == target:
            return mid
        elif nums[mid] < target:
            lo = mid + 1
        else:
            hi = mid - 1
    return -1
```

**C++**
```cpp
#include <vector>

int binarySearch(const std::vector<int>& nums, int target) {
    int lo = 0, hi = (int)nums.size() - 1;
    while (lo <= hi) {                    // note: <= because hi is inclusive
        int mid = lo + (hi - lo) / 2;     // overflow-safe mid
        if (nums[mid] == target) return mid;
        else if (nums[mid] < target) lo = mid + 1;
        else hi = mid - 1;
    }
    return -1;
}
```

**TypeScript**
```typescript
function binarySearch(nums: number[], target: number): number {
    let lo = 0, hi = nums.length - 1;
    while (lo <= hi) {                    // note: <= because hi is inclusive
        const mid = lo + Math.floor((hi - lo) / 2);
        if (nums[mid] === target) return mid;
        else if (nums[mid] < target) lo = mid + 1;
        else hi = mid - 1;
    }
    return -1;
}
```

> **C++ trap**: `(lo + hi) / 2` can overflow `int` when both are large — always write `lo + (hi - lo) / 2`.

### Lower Bound / Upper Bound (the robust form)

Instead of "find the target", search for a **boundary**: the first index where a predicate flips. This variant never has off-by-one bugs because `hi` is **exclusive**.

- **lower_bound**: first index with `nums[i] >= target` (leftmost insertion point)
- **upper_bound**: first index with `nums[i] > target` (rightmost insertion point)

Together they answer counting queries: `count(x) = upper_bound(x) - lower_bound(x)`.

```mermaid
flowchart TD
    subgraph Arr["nums = [1, 3, 3, 3, 5, 7]   target = 3"]
        direction LR
        A1["1"] --- A2["3"] --- A3["3"] --- A4["3"] --- A5["5"] --- A6["7"]
    end
    Arr ~~~ Bounds
    subgraph Bounds["Search bounds"]
        direction LR
        LB["lower_bound = 1<br/>first ≥ 3"] ~~~ UB["upper_bound = 4<br/>first > 3"]
    end
```

**Python**
```python
def lower_bound(nums, target):
    """First index i with nums[i] >= target (== bisect_left)."""
    lo, hi = 0, len(nums)               # hi is exclusive
    while lo < hi:
        mid = (lo + hi) // 2
        if nums[mid] < target:
            lo = mid + 1
        else:
            hi = mid
    return lo

def upper_bound(nums, target):
    """First index i with nums[i] > target (== bisect_right)."""
    lo, hi = 0, len(nums)               # hi is exclusive
    while lo < hi:
        mid = (lo + hi) // 2
        if nums[mid] <= target:
            lo = mid + 1
        else:
            hi = mid
    return lo
```

**C++**
```cpp
#include <vector>

int lowerBound(const std::vector<int>& nums, int target) {
    // First index i with nums[i] >= target (== std::lower_bound).
    int lo = 0, hi = (int)nums.size();   // hi is exclusive
    while (lo < hi) {
        int mid = lo + (hi - lo) / 2;
        if (nums[mid] < target) lo = mid + 1;
        else hi = mid;
    }
    return lo;
}

int upperBound(const std::vector<int>& nums, int target) {
    // First index i with nums[i] > target (== std::upper_bound).
    int lo = 0, hi = (int)nums.size();   // hi is exclusive
    while (lo < hi) {
        int mid = lo + (hi - lo) / 2;
        if (nums[mid] <= target) lo = mid + 1;
        else hi = mid;
    }
    return lo;
}
```

**TypeScript**
```typescript
function lowerBound(nums: number[], target: number): number {
    // First index i with nums[i] >= target.
    let lo = 0, hi = nums.length;        // hi is exclusive
    while (lo < hi) {
        const mid = lo + Math.floor((hi - lo) / 2);
        if (nums[mid] < target) lo = mid + 1;
        else hi = mid;
    }
    return lo;
}

function upperBound(nums: number[], target: number): number {
    // First index i with nums[i] > target.
    let lo = 0, hi = nums.length;        // hi is exclusive
    while (lo < hi) {
        const mid = lo + Math.floor((hi - lo) / 2);
        if (nums[mid] <= target) lo = mid + 1;
        else hi = mid;
    }
    return lo;
}
```

For `nums = [1, 3, 3, 3, 5, 7]`, `target = 3`: `lower_bound = 1`, `upper_bound = 4`, so **3 appears `4 - 1 = 3` times**. ✓

### Search in Rotated Sorted Array

A sorted array rotated at an unknown pivot has one **sorted half** at every mid. Check which half is sorted, then check whether the target lies inside that half's range.

```mermaid
flowchart TD
    subgraph Rot["[4, 5, 6, 7, 0, 1, 2] — sorted [0..2] rotated left by 4"]
        direction LR
        A1["4"] --- A2["5"] --- A3["6"] --- A4["7"] --- A5["0"] --- A6["1"] --- A7["2"]
    end
    Rot ~~~ Logic
    L1["mid = 7"] --> L2{"nums[lo] ≤ nums[mid]?<br/>(left half sorted)"}
    L2 -- "yes" --> L3{"target in [nums[lo], nums[mid])?"}
    L3 -- "yes" --> L4["hi = mid - 1"]
    L3 -- "no" --> L5["lo = mid + 1"]
    L2 -- "no — right half sorted" --> L6{"target in (nums[mid], nums[hi]]?"}
    L6 -- "yes" --> L5
    L6 -- "no" --> L4
```

**Python**
```python
def search_rotated(nums, target):
    lo, hi = 0, len(nums) - 1
    while lo <= hi:
        mid = (lo + hi) // 2
        if nums[mid] == target:
            return mid
        if nums[lo] <= nums[mid]:                  # left half is sorted
            if nums[lo] <= target < nums[mid]:
                hi = mid - 1                       # target inside sorted half
            else:
                lo = mid + 1
        else:                                      # right half is sorted
            if nums[mid] < target <= nums[hi]:
                lo = mid + 1                       # target inside sorted half
            else:
                hi = mid - 1
    return -1
```

**C++**
```cpp
#include <vector>

int searchRotated(const std::vector<int>& nums, int target) {
    int lo = 0, hi = (int)nums.size() - 1;
    while (lo <= hi) {
        int mid = lo + (hi - lo) / 2;
        if (nums[mid] == target) return mid;
        if (nums[lo] <= nums[mid]) {               // left half is sorted
            if (nums[lo] <= target && target < nums[mid]) hi = mid - 1;
            else lo = mid + 1;
        } else {                                   // right half is sorted
            if (nums[mid] < target && target <= nums[hi]) lo = mid + 1;
            else hi = mid - 1;
        }
    }
    return -1;
}
```

**TypeScript**
```typescript
function searchRotated(nums: number[], target: number): number {
    let lo = 0, hi = nums.length - 1;
    while (lo <= hi) {
        const mid = lo + Math.floor((hi - lo) / 2);
        if (nums[mid] === target) return mid;
        if (nums[lo] <= nums[mid]) {               // left half is sorted
            if (nums[lo] <= target && target < nums[mid]) hi = mid - 1;
            else lo = mid + 1;
        } else {                                   // right half is sorted
            if (nums[mid] < target && target <= nums[hi]) lo = mid + 1;
            else hi = mid - 1;
        }
    }
    return -1;
}
```

### Binary Search on the Answer

When a quantity is **monotonically searchable** ("if x works, everything above x works"), binary search the answer space itself — even with no array in sight.

Examples: minimum eating speed (Koko eating bananas), minimum capacity to ship packages in D days, split array largest sum. The predicate check is problem-specific; the loop is always the lower/upper bound template above.

---

## Quickselect

Find the **k-th smallest/largest element** in O(n) average time — faster than sorting (O(n log n)). It's quicksort's partition, but you only recurse into the side that contains the k-th element.

```
partition(nums, lo, hi) → p   where nums[lo..p-1] < nums[p] ≤ nums[p+1..hi]
if p == k: done
if p < k: search right of p
if p > k: search left of p
```

**Python**
```python
def quickselect(nums, k):
    """Return the k-th smallest element (0-indexed). Average O(n)."""
    nums = list(nums)                 # work on a copy — don't mutate the caller
    lo, hi = 0, len(nums) - 1
    while lo < hi:
        mid = (lo + hi) // 2          # middle element as pivot (deterministic)
        nums[mid], nums[hi] = nums[hi], nums[mid]
        store = lo
        for i in range(lo, hi):       # Lomuto partition
            if nums[i] < nums[hi]:
                nums[i], nums[store] = nums[store], nums[i]
                store += 1
        nums[store], nums[hi] = nums[hi], nums[store]
        if store == k:
            break
        elif store < k:
            lo = store + 1
        else:
            hi = store - 1
    return nums[k]
```

**C++**
```cpp
#include <vector>
#include <algorithm>

int quickselect(std::vector<int> nums, int k) {
    // Return the k-th smallest element (0-indexed). Average O(n).
    int lo = 0, hi = (int)nums.size() - 1;
    while (lo < hi) {
        int mid = lo + (hi - lo) / 2;   // middle element as pivot (deterministic)
        std::swap(nums[mid], nums[hi]);
        int store = lo;
        for (int i = lo; i < hi; i++) { // Lomuto partition
            if (nums[i] < nums[hi]) {
                std::swap(nums[i], nums[store]);
                store++;
            }
        }
        std::swap(nums[store], nums[hi]);
        if (store == k) break;
        else if (store < k) lo = store + 1;
        else hi = store - 1;
    }
    return nums[k];
}
```

**TypeScript**
```typescript
function quickselect(nums: number[], k: number): number {
    // Return the k-th smallest element (0-indexed). Average O(n).
    const arr = nums.slice();           // work on a copy — don't mutate the caller
    let lo = 0, hi = arr.length - 1;
    while (lo < hi) {
        const mid = lo + Math.floor((hi - lo) / 2); // middle pivot (deterministic)
        [arr[mid], arr[hi]] = [arr[hi], arr[mid]];
        let store = lo;
        for (let i = lo; i < hi; i++) { // Lomuto partition
            if (arr[i] < arr[hi]) {
                [arr[i], arr[store]] = [arr[store], arr[i]];
                store++;
            }
        }
        [arr[store], arr[hi]] = [arr[hi], arr[store]];
        if (store === k) break;
        else if (store < k) lo = store + 1;
        else hi = store - 1;
    }
    return arr[k];
}
```

- k-th **largest** = `quickselect(nums, len(nums) - k)`
- Worst case O(n²) (adversarial pivots); randomizing the pivot makes that astronomically unlikely — `std::nth_element` in C++ is the production answer

---

## 2D Arrays (Matrices)

Stored **row-major**: row `i` lives contiguously before row `i+1`. Iterating columns-first across a row-major matrix wrecks cache performance — iterate rows first when you have a choice.

```mermaid
flowchart TD
    subgraph Matrix["matrix[3][3]"]
        direction TB
        R1["1 2 3"]
        R2["4 5 6"]
        R3["7 8 9"]
    end
    Matrix ~~~ Linear
    subgraph Linear["row-major memory: 1 2 3 4 5 6 7 8 9"]
        direction LR
        M1["1"] --- M2["2"] --- M3["3"] --- M4["4"] --- M5["5"] --- M6["6"] --- M7["7"] --- M8["8"] --- M9["9"]
    end
```

### Spiral Order

Peel the matrix layer by layer: top row → right column → bottom row (if any remain) → left column (if any remain).

**Python**
```python
def spiral_order(matrix):
    result = []
    top, bottom = 0, len(matrix) - 1
    left, right = 0, len(matrix[0]) - 1
    while top <= bottom and left <= right:
        for col in range(left, right + 1):          # top row →
            result.append(matrix[top][col])
        top += 1
        for row in range(top, bottom + 1):          # right column ↓
            result.append(matrix[row][right])
        right -= 1
        if top <= bottom:                           # still rows left?
            for col in range(right, left - 1, -1):  # bottom row ←
                result.append(matrix[bottom][col])
            bottom -= 1
        if left <= right:                           # still columns left?
            for row in range(bottom, top - 1, -1):  # left column ↑
                result.append(matrix[row][left])
            left += 1
    return result
```

**C++**
```cpp
#include <vector>

std::vector<int> spiralOrder(const std::vector<std::vector<int>>& matrix) {
    std::vector<int> result;
    int top = 0, bottom = (int)matrix.size() - 1;
    int left = 0, right = (int)matrix[0].size() - 1;
    while (top <= bottom && left <= right) {
        for (int col = left; col <= right; col++) result.push_back(matrix[top][col]); // top row →
        top++;
        for (int row = top; row <= bottom; row++) result.push_back(matrix[row][right]); // right col ↓
        right--;
        if (top <= bottom) {                         // still rows left?
            for (int col = right; col >= left; col--) result.push_back(matrix[bottom][col]); // bottom row ←
            bottom--;
        }
        if (left <= right) {                         // still columns left?
            for (int row = bottom; row >= top; row--) result.push_back(matrix[row][left]); // left col ↑
            left++;
        }
    }
    return result;
}
```

**TypeScript**
```typescript
function spiralOrder(matrix: number[][]): number[] {
    const result: number[] = [];
    let top = 0, bottom = matrix.length - 1;
    let left = 0, right = matrix[0].length - 1;
    while (top <= bottom && left <= right) {
        for (let col = left; col <= right; col++) result.push(matrix[top][col]);       // top row →
        top++;
        for (let row = top; row <= bottom; row++) result.push(matrix[row][right]);     // right col ↓
        right--;
        if (top <= bottom) {                          // still rows left?
            for (let col = right; col >= left; col--) result.push(matrix[bottom][col]); // bottom row ←
            bottom--;
        }
        if (left <= right) {                          // still columns left?
            for (let row = bottom; row >= top; row--) result.push(matrix[row][left]);   // left col ↑
            left++;
        }
    }
    return result;
}
```

### Rotate Image 90° Clockwise — Transpose + Reverse Rows

```mermaid
flowchart TD
    subgraph Orig["Original"]
        direction TB
        R1["1 2 3"]
        R2["4 5 6"]
        R3["7 8 9"]
    end
    Orig ~~~ Trans
    subgraph Trans["Transposed (swap across diagonal)"]
        direction TB
        T1["1 4 7"]
        T2["2 5 8"]
        T3["3 6 9"]
    end
    Trans ~~~ Final
    subgraph Final["Rows reversed → rotated 90° clockwise"]
        direction TB
        F1["7 4 1"]
        F2["8 5 2"]
        F3["9 6 3"]
    end
```

**Python**
```python
def rotate_image(matrix):
    n = len(matrix)
    for i in range(n):                 # transpose in place
        for j in range(i + 1, n):
            matrix[i][j], matrix[j][i] = matrix[j][i], matrix[i][j]
    for row in matrix:                 # reverse each row
        row.reverse()
    return matrix
```

**C++**
```cpp
#include <vector>
#include <algorithm>

void rotateImage(std::vector<std::vector<int>>& matrix) {
    int n = (int)matrix.size();
    for (int i = 0; i < n; i++) {          // transpose in place
        for (int j = i + 1; j < n; j++) {
            std::swap(matrix[i][j], matrix[j][i]);
        }
    }
    for (auto& row : matrix) {             // reverse each row
        std::reverse(row.begin(), row.end());
    }
}
```

**TypeScript**
```typescript
function rotateImage(matrix: number[][]): number[][] {
    const n = matrix.length;
    for (let i = 0; i < n; i++) {          // transpose in place
        for (let j = i + 1; j < n; j++) {
            [matrix[i][j], matrix[j][i]] = [matrix[j][i], matrix[i][j]];
        }
    }
    for (const row of matrix) {            // reverse each row
        row.reverse();
    }
    return matrix;
}
```

### Set Matrix Zeroes — O(1) Space

Use the **first row and first column as markers** for which rows/columns must be zeroed, with two flags for the first row/column themselves.

**Python**
```python
def set_matrix_zeroes(matrix):
    rows, cols = len(matrix), len(matrix[0])
    first_row_zero = any(matrix[0][j] == 0 for j in range(cols))
    first_col_zero = any(matrix[i][0] == 0 for i in range(rows))
    for i in range(1, rows):              # mark using row 0 / col 0
        for j in range(1, cols):
            if matrix[i][j] == 0:
                matrix[i][0] = 0
                matrix[0][j] = 0
    for i in range(1, rows):              # zero the marked cells
        for j in range(1, cols):
            if matrix[i][0] == 0 or matrix[0][j] == 0:
                matrix[i][j] = 0
    if first_row_zero:                    # finally, row 0 / col 0
        for j in range(cols):
            matrix[0][j] = 0
    if first_col_zero:
        for i in range(rows):
            matrix[i][0] = 0
    return matrix
```

**C++**
```cpp
#include <vector>

void setMatrixZeroes(std::vector<std::vector<int>>& matrix) {
    int rows = (int)matrix.size(), cols = (int)matrix[0].size();
    bool firstRowZero = false, firstColZero = false;
    for (int j = 0; j < cols; j++) if (matrix[0][j] == 0) firstRowZero = true;
    for (int i = 0; i < rows; i++) if (matrix[i][0] == 0) firstColZero = true;
    for (int i = 1; i < rows; i++) {      // mark using row 0 / col 0
        for (int j = 1; j < cols; j++) {
            if (matrix[i][j] == 0) {
                matrix[i][0] = 0;
                matrix[0][j] = 0;
            }
        }
    }
    for (int i = 1; i < rows; i++) {      // zero the marked cells
        for (int j = 1; j < cols; j++) {
            if (matrix[i][0] == 0 || matrix[0][j] == 0) matrix[i][j] = 0;
        }
    }
    if (firstRowZero) for (int j = 0; j < cols; j++) matrix[0][j] = 0;
    if (firstColZero) for (int i = 0; i < rows; i++) matrix[i][0] = 0;
}
```

**TypeScript**
```typescript
function setMatrixZeroes(matrix: number[][]): number[][] {
    const rows = matrix.length, cols = matrix[0].length;
    let firstRowZero = false, firstColZero = false;
    for (let j = 0; j < cols; j++) if (matrix[0][j] === 0) firstRowZero = true;
    for (let i = 0; i < rows; i++) if (matrix[i][0] === 0) firstColZero = true;
    for (let i = 1; i < rows; i++) {      // mark using row 0 / col 0
        for (let j = 1; j < cols; j++) {
            if (matrix[i][j] === 0) {
                matrix[i][0] = 0;
                matrix[0][j] = 0;
            }
        }
    }
    for (let i = 1; i < rows; i++) {      // zero the marked cells
        for (let j = 1; j < cols; j++) {
            if (matrix[i][0] === 0 || matrix[0][j] === 0) matrix[i][j] = 0;
        }
    }
    if (firstRowZero) for (let j = 0; j < cols; j++) matrix[0][j] = 0;
    if (firstColZero) for (let i = 0; i < rows; i++) matrix[i][0] = 0;
    return matrix;
}
```

> **Trap**: zeroing row 0 / column 0 *first* destroys the markers and zeroes the whole matrix. Markers must be consumed last.

---

## Common Patterns & Problems

### Pattern Recognition Table

| Signal in the problem | Reach for |
|-----------------------|-----------|
| Sorted array | Binary search or converging two pointers |
| Pair/triplet with target sum | Hash map (unsorted) or two pointers (sorted) |
| Contiguous subarray/substring, positives only | Sliding window |
| Contiguous subarray sum, negatives possible | Prefix sums + hash map |
| "K-th largest/smallest" | Heap O(n log k) or quickselect O(n) average |
| Max subarray sum | Kadane's |
| In-place removal/compaction | Slow/fast pointers |
| Rotate/rearrange in place | Reversal trick |
| "Min value that satisfies..." | Binary search on the answer |
| Intervals | Sort by start, then sweep |

### Pattern 1: Two Sum — Hash Map (unsorted)

**Python**
```python
def two_sum(nums, target):
    seen = {}                          # value → index
    for i, num in enumerate(nums):
        complement = target - num
        if complement in seen:
            return [seen[complement], i]
        seen[num] = i
    return []
```

**C++**
```cpp
#include <vector>
#include <unordered_map>

std::vector<int> twoSum(const std::vector<int>& nums, int target) {
    std::unordered_map<int, int> seen;              // value → index
    for (int i = 0; i < (int)nums.size(); i++) {
        int complement = target - nums[i];
        auto it = seen.find(complement);
        if (it != seen.end()) return {it->second, i};
        seen[nums[i]] = i;
    }
    return {};
}
```

**TypeScript**
```typescript
function twoSum(nums: number[], target: number): number[] {
    const seen = new Map<number, number>();          // value → index
    for (let i = 0; i < nums.length; i++) {
        const complement = target - nums[i];
        const j = seen.get(complement);
        if (j !== undefined) return [j, i];
        seen.set(nums[i], i);
    }
    return [];
}
```

One pass, O(n) time / O(n) space. The insert-after-check order also handles `target = 2x` duplicates correctly (e.g. `[3, 3]`, target 6).

### Pattern 2: Product of Array Except Self — Prefix/Suffix Products

No division allowed: build running products from the left and right.

**Python**
```python
def product_except_self(nums):
    n = len(nums)
    result = [1] * n
    prefix = 1
    for i in range(n):                 # result[i] = product of everything left of i
        result[i] = prefix
        prefix *= nums[i]
    suffix = 1
    for i in range(n - 1, -1, -1):     # multiply in product of everything right of i
        result[i] *= suffix
        suffix *= nums[i]
    return result
```

**C++**
```cpp
#include <vector>

std::vector<long long> productExceptSelf(const std::vector<int>& nums) {
    int n = (int)nums.size();
    std::vector<long long> result(n, 1);
    long long prefix = 1;
    for (int i = 0; i < n; i++) {          // result[i] = product of everything left of i
        result[i] = prefix;
        prefix *= nums[i];
    }
    long long suffix = 1;
    for (int i = n - 1; i >= 0; i--) {     // multiply in product of everything right of i
        result[i] *= suffix;
        suffix *= nums[i];
    }
    return result;
}
```

**TypeScript**
```typescript
function productExceptSelf(nums: number[]): number[] {
    const n = nums.length;
    const result = new Array<number>(n).fill(1);
    let prefix = 1;
    for (let i = 0; i < n; i++) {          // result[i] = product of everything left of i
        result[i] = prefix;
        prefix *= nums[i];
    }
    let suffix = 1;
    for (let i = n - 1; i >= 0; i--) {     // multiply in product of everything right of i
        result[i] *= suffix;
        suffix *= nums[i];
    }
    return result;
}
```

### Pattern 3: Merge Intervals — Sort + Sweep

**Python**
```python
def merge_intervals(intervals):
    intervals = sorted(intervals, key=lambda iv: iv[0])
    merged = []
    for start, end in intervals:
        if merged and start <= merged[-1][1]:    # overlaps the last merged interval
            merged[-1][1] = max(merged[-1][1], end)
        else:
            merged.append([start, end])
    return merged
```

**C++**
```cpp
#include <vector>
#include <algorithm>

std::vector<std::vector<int>> mergeIntervals(std::vector<std::vector<int>> intervals) {
    std::sort(intervals.begin(), intervals.end());   // sorts by start (then end)
    std::vector<std::vector<int>> merged;
    for (auto& interval : intervals) {
        if (!merged.empty() && interval[0] <= merged.back()[1]) { // overlaps
            merged.back()[1] = std::max(merged.back()[1], interval[1]);
        } else {
            merged.push_back(interval);
        }
    }
    return merged;
}
```

**TypeScript**
```typescript
function mergeIntervals(intervals: number[][]): number[][] {
    const sorted = [...intervals].sort((a, b) => a[0] - b[0]);
    const merged: number[][] = [];
    for (const [start, end] of sorted) {
        const last = merged[merged.length - 1];
        if (last && start <= last[1]) {             // overlaps the last merged interval
            last[1] = Math.max(last[1], end);
        } else {
            merged.push([start, end]);
        }
    }
    return merged;
}
```

---

## Time & Space Complexity

| Operation | Time | Space | Notes |
|-----------|------|-------|-------|
| Access by index | O(1) | O(1) | Address arithmetic |
| Linear search | O(n) | O(1) | |
| Binary search | O(log n) | O(1) | Sorted input only |
| Append | O(1) amortized | O(1) | O(n) worst case (resize) |
| Insert/delete at index | O(n) | O(1) | Shifting |
| Reverse | O(n) | O(1) | Two-pointer swap |
| Rotate (reversal trick) | O(n) | O(1) | Three reversals |

| Algorithm | Time | Space | Notes |
|-----------|------|-------|-------|
| Two pointers (sorted pair sum) | O(n) | O(1) | O(n log n) if you must sort first |
| Two sum (hash map) | O(n) | O(n) | Works unsorted |
| Sliding window | O(n) | O(1)–O(k) | Positives only for shrink-based windows |
| Prefix sums (build) | O(n) | O(n) | Range queries then O(1) |
| Subarray sum = k | O(n) | O(n) | Prefix + hash map; handles negatives |
| Kadane's | O(n) | O(1) | Max subarray sum |
| Quickselect | O(n) avg, O(n²) worst | O(1) extra | k-th element |
| Sort | O(n log n) | O(n)–O(log n) | std::sort / built-ins |
| Spiral order | O(m·n) | O(1) extra | Output excluded |
| Rotate image | O(n²) | O(1) | Transpose + reverse |
| Set matrix zeroes | O(m·n) | O(1) | First row/col as markers |

---

## Quick Reference

### When to use what technique?
- **Hash map**: lookups, pair sums, counting frequencies, deduplication — trades space for time
- **Two pointers (converging)**: sorted arrays, palindromes, pair/triplet sums, container problems
- **Two pointers (slow/fast)**: in-place removal, dedup, partitioning, compaction
- **Sliding window**: contiguous subarray/substring with a max/min/longest/shortest objective (positives only)
- **Prefix sums**: repeated range-sum queries, subarray-sum counting with negatives
- **Kadane's**: maximum subarray sum
- **Binary search**: sorted data, rotated sorted arrays, monotonic answer spaces
- **Quickselect**: k-th smallest/largest without a full sort
- **Reversal trick**: rotations in O(1) space

### Common Mistakes
1. **Off-by-one in window size** — the window `[left..right]` holds `right - left + 1` elements
2. **`(lo + hi) / 2` overflow in C++** — write `lo + (hi - lo) / 2`
3. **Removing while iterating forward** — skips the element after each removal; use slow/fast compaction
4. **Forgetting `k %= n` in rotate** — out-of-bounds when `k ≥ n`
5. **Sliding window on arrays with negatives** — shrinking heuristics break; use prefix sums
6. **`best = 0` initialization in Kadane's** — fails all-negative arrays; use `nums[0]`
7. **Missing `{0: 1}` seed in subarray-sum counting** — misses subarrays starting at index 0
8. **Zeroing row 0 / col 0 too early in Set Matrix Zeroes** — destroys the markers; apply them last
9. **Python slice vs view confusion** — `arr[1:4]` copies; mutations don't affect the original

### Problems by Difficulty

**Easy**: Two Sum, Best Time to Buy and Sell Stock, Contains Duplicate, Remove Duplicates from Sorted Array, Move Zeroes, Merge Sorted Array, Missing Number, Plus One, Rotate Array, Intersection of Two Arrays II, Maximum Subarray, Single Number

**Medium**: Product of Array Except Self, Container With Most Water, 3Sum, 3Sum Closest, Sort Colors, Missing Ranges, Rotate Image, Spiral Matrix, Set Matrix Zeroes, Search in Rotated Sorted Array, Find Minimum in Rotated Sorted Array, Longest Substring Without Repeating Characters, Minimum Size Subarray Sum, Subarray Sum Equals K, Top K Frequent Elements, Merge Intervals, Insert Interval, Find First and Last Position of Element in Sorted Array, Kth Largest Element in an Array, Majority Element II

**Hard**: Median of Two Sorted Arrays, Trapping Rain Water, First Missing Positive, Sliding Window Maximum, Minimum Window Substring, Longest Consecutive Sequence, Count of Smaller Numbers After Self, Max Value of Equation

---

## Interview Q&A

**Q1: Why is array access O(1)?**
The base address and element size are known, so `arr[i]` computes `base + i × size` — one multiplication and one addition, independent of n. No traversal involved.

**Q2: What is amortized analysis? Give an example.**
Averaging occasional expensive operations over many cheap ones. Dynamic array append is O(1) *amortized*: doubling capacity means total copy work across n appends is under 2n, even though a single resize costs O(n).

**Q3: Array vs linked list — when would you pick a linked list?**
When you need O(1) insertions/deletions at positions you already hold pointers to (event queues, LRU caches), or when you can't allocate one large contiguous block. Otherwise arrays win: O(1) indexing, better cache locality, no pointer overhead.

**Q4: When does binary search apply beyond sorted arrays?**
Whenever the search space is *monotonic* — a predicate that is false up to some point and true after (or vice versa): rotated sorted arrays, answer-space problems (min speed/capacity), finding boundaries in noisy data. If you can phrase "check(x)" such that the answer flips exactly once, you can binary search x.

**Q5: Two Sum — hash map or two pointers?**
Hash map: O(n) time, O(n) space, works unsorted, one pass. Two pointers: O(n) after an O(n log n) sort, O(1) extra space, but indices get scrambled by sorting (fine if you must return values, not indices). Sorted input → two pointers; otherwise hash map.

**Q6: How do you detect that a problem is a sliding window problem?**
Keywords like "contiguous", "subarray", "substring" combined with a longest/shortest/max/min objective, where adding an element moves the metric one way and removing moves it the other (monotonic). The window must be able to shrink toward validity — which is why negative numbers break sum-based windows.

**Q7: Why does prefix sum + hash map solve "subarray sum = k" with negatives?**
`sum(i..j) = prefix[j] - prefix[i-1] = k` ⟺ `prefix[i-1] = prefix[j] - k`. While scanning, count how many earlier prefixes equal `current - k` — each corresponds to a valid start. The hash map stores prefix frequencies as you go.

**Q8: Why is quickselect O(n) average but quicksort O(n log n)?**
Each partition is O(range), but quickselect recurses into **only one side** — the side containing k. Expected sizes n + n/2 + n/4 + ... = 2n → O(n). Quicksort must process both sides, adding the log n factor.

**Q9: Rotate an array by k without extra space?**
Three reversals: reverse the whole array, reverse the first k, reverse the rest. O(n) time, O(1) space. (Cyclic replacement with GCD also works but is harder to get right.)

**Q10: What is cache locality and why does it favor arrays?**
CPUs fetch memory in cache lines (~64 bytes). Reading `arr[0]` pulls its neighbors into cache, so subsequent accesses are nearly free. Linked list nodes are scattered, so every hop is a potential cache miss — an array traversal can be several times faster in practice at the same big-O.

---

## Implementations

Full implementations available in:
- **Python**: `arrays/arrays.py`
- **C++**: `arrays/arrays.cpp`
- **TypeScript**: `arrays/arrays.ts`

### Running Python
```bash
python3 arrays/arrays.py
```

### Running C++
```bash
g++ -std=c++17 -Wall -o arrays arrays/arrays.cpp
./arrays
```
Note: The C++ file includes all necessary headers (`<iostream>`, `<vector>`, `<string>`, `<algorithm>`, `<climits>`, `<cassert>`, `<unordered_map>`).

### Running TypeScript
```bash
npx ts-node arrays/arrays.ts
# Or compile first:
tsc --strict --target es2020 --outDir /tmp/arrays-out arrays/arrays.ts
node /tmp/arrays-out/arrays/arrays.js
```

---

*Last Updated: August 2026*
