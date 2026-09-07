# Heaps & Priority Queues — Complete Interview Guide

## Table of Contents
1. [What is a Heap?](#what-is-a-heap)
2. [Heap Properties](#heap-properties)
3. [Min-Heap vs Max-Heap](#min-heap-vs-max-heap)
4. [Heap Operations](#heap-operations)
5. [Building a Heap from Scratch](#building-a-heap-from-scratch)
6. [Priority Queues](#priority-queues)
7. [Common Patterns & Problems](#common-patterns--problems)
8. [Heap vs BST vs Sorted Array](#heap-vs-bst-vs-sorted-array)
9. [Time & Space Complexity](#time--space-complexity)
10. [Quick Reference](#quick-reference)
11. [Interview Q&A](#interview-q--a)
12. [Implementations](#implementations)

---

## What is a Heap?

A **heap** is a complete binary tree that satisfies the **heap property**: every node is ≥ (max-heap) or ≤ (min-heap) its children.

```mermaid
flowchart TD
    subgraph MinHeap["Min-heap — parent ≤ children (root is the minimum)"]
        direction TB
        A1(("1")) --> B1(("3"))
        A1 --> C1(("2"))
        B1 --> D1(("6"))
        B1 --> E1(("5"))
        C1 --> F1(("7"))
    end
    subgraph MaxHeap["Max-heap — parent ≥ children (root is the maximum)"]
        direction TB
        A2(("9")) --> B2(("7"))
        A2 --> C2(("8"))
        B2 --> D2(("5"))
        B2 --> E2(("6"))
        C2 --> F2(("4"))
    end
    MinHeap ~~~ MaxHeap
```

**Why heaps matter in interviews:**
- **O(log n) insert and extract-max/min** — the sweet spot between a sorted array (O(n) insert) and an unsorted one (O(n) extract)
- **Top-K problems** become O(n log k) instead of O(n log n)
- **Priority queues** (Dijkstra, Prim, Huffman, scheduling) are heaps under the hood

### The complete-tree property

A heap is **complete**: all levels are fully filled except possibly the last, which fills left-to-right. This is what lets a heap live in a **plain array** — no pointers needed.

```
Array: [1, 3, 2, 6, 5, 7]

         1
        / \
       3   2
      / \   \
     6   5   7
```

| Relation | Formula |
|----------|---------|
| Left child of `i` | `2*i + 1` |
| Right child of `i` | `2*i + 2` |
| Parent of `i` | `(i - 1) // 2` |

---

## Heap Properties

1. **Complete**: every level filled except possibly the last (left-filled) → the array representation has no gaps.
2. **Heap order**: parent ≤ children (min-heap) or parent ≥ children (max-heap).
3. **No ordering across siblings** — the heap is *not* a sorted structure; it only guarantees the extreme at the root.
4. **Height is always O(log n)** because the tree is complete.

> **Critical distinction:** a heap is **not** a sorted array. `[1, 3, 2, 6, 5, 7]` is a valid min-heap — 3 and 2 are out of order, but the heap doesn't care. To get sorted output, you *pop* repeatedly, which is **heap sort** (O(n log n), O(1) extra space).

---

## Min-Heap vs Max-Heap

| Aspect | Min-heap | Max-heap |
|--------|----------|----------|
| Root is | **Smallest** element | **Largest** element |
| Parent vs children | parent ≤ children | parent ≥ children |
| Extract | `pop()` returns the min | `pop()` returns the max |
| Typical use | Top-K *largest*, Dijkstra, Huffman | Top-K *smallest*, scheduling by priority |

**The negation trick:** many languages (Python `heapq`, or a library min-heap) only give you a min-heap. To get a max-heap, **store negatives**:

```python
import heapq
max_heap = []
heapq.heappush(max_heap, -x)   # -5 < -3, so the "smallest" negative is the largest x
largest = -heapq.heappop(max_heap)
```

In C++, `std::priority_queue` is a **max-heap** by default; add `greater<int>` for a min-heap. In TypeScript, use a library like `@datastructures-js/priority-queue` or implement the sift functions (included in this guide's implementations).

---

## Heap Operations

| Operation | Time | Notes |
|-----------|------|-------|
| `peek()` | O(1) | The root — min or max |
| `push(x)` | O(log n) | Append + sift up |
| `pop()` | O(log n) | Remove root, move last to root, sift down |
| `heapify(array)` | O(n) | Build a heap from an array in linear time |
| `replace(x)` | O(log n) | Pop + push in one step (smaller constant) |
| Search | O(n) | Heaps don't support fast search |

### Push — append, then sift up

1. Append the new value at the end (keeps completeness).
2. **Sift up:** while it's smaller (min-heap) than its parent, swap with the parent.

```
push(2) into [1, 3, 4]        →  append → [1, 3, 4, 2] → swap 2 & 3 → [1, 2, 4, 3]

        1                           1                           1
       / \                         / \                         / \
      3   4                       3   4                       2   4
     /                           /                           /
    2                           2                           3
```

### Pop — replace root, then sift down

1. Save the root (the min/max).
2. Move the **last** element to the root.
3. **Sift down:** while it's larger (min-heap) than its smaller child, swap with that child.

```
pop() from [1, 2, 4, 3]  →  save 1, move 3 up → [3, 2, 4] → swap 3 & 2 → [2, 3, 4]

        1                           3                           2
       / \                         / \                         / \
      2   4                       2   4                       3   4
     /                           /
    3
```

---

## Building a Heap from Scratch

`heapify` builds a heap in **O(n)** — not O(n log n) — by sifting down from the last internal node up to the root. Most of the nodes are near the bottom and sift at most a couple of levels.

```mermaid
flowchart TD
    A(("5")) --> B(("3"))
    A --> C(("8"))
    B --> D(("1"))
    B --> E(("9"))
    C --> F(("2"))
    A === X1["sift down from the last internal node<br/>(index n//2 - 1) up to the root"]
```

**Python** (`heapq.heapify` does it for you):
```python
import heapq
heap = [5, 3, 8, 1, 9, 2]
heapq.heapify(heap)   # O(n) in-place
# heap == [1, 3, 2, 5, 9, 8]
```

**C++** (range constructor heapifies in O(n)):
```cpp
priority_queue<int> maxHeap(begin(vec), end(vec));
```

**TypeScript** — the guide's `MinHeap` class exposes `push`/`pop`; for O(n) heapify, build with repeated sift-down (see `heaps.ts`).

### Why O(n)?

The total work is a sum over levels: level `k` (from the bottom) has `n/2^(k+1)` nodes, each sifting at most `k` levels. That sums to a constant factor times n — **not** n log n. The common "push each element" alternative is genuinely O(n log n), so for large inputs heapify matters.

---

## Priority Queues

A **priority queue** is an abstract data type where `pop()` returns the **highest-priority** item, not the oldest. A heap is the standard implementation.

| ADT | `pop()` returns | Implementation |
|-----|-----------------|----------------|
| Queue (FIFO) | Oldest item | Linked list / ring buffer |
| Stack (LIFO) | Newest item | Array / linked list |
| **Priority queue** | Highest priority | **Heap** (usually) |

```mermaid
flowchart TD
    subgraph PQ["Priority queue: pop() always returns the max"]
        direction TB
        H1(("9")) --> H2(("7"))
        H1 --> H3(("8"))
        H2 --> H4(("5"))
        H2 --> H5(("6"))
        H3 --> H6(("4"))
    end
```

**C++** — `std::priority_queue`:
```cpp
priority_queue<int> pq;                    // max-heap (default)
pq.push(3); pq.push(1); pq.push(2);
pq.top();                                   // 3
pq.pop();                                   // removes 3

priority_queue<int, vector<int>, greater<int>> minPq;  // min-heap
```

**Python** — `heapq` (min-heap only; negate for max):
```python
import heapq
pq = []
heapq.heappush(pq, 3)
heapq.heappush(pq, 1)
pq[0]           # 1 — peek is heap[0]
heapq.heappop(pq)
```

**TypeScript** — use a library, or the `MinHeap` class in `heaps.ts`:
```typescript
const pq = new MinHeap();
pq.push(3); pq.push(1); pq.push(2);
pq.peek();   // 1
pq.pop();    // 1
```

**Custom priorities:** store tuples and let the first element be the priority — `(priority, item)`. For ties, a second field keeps the ordering deterministic (e.g. `(freq, value)` in Top-K Frequent).

---

## Common Patterns & Problems

### Pattern 1: Kth Largest Element — LC 215

**Min-heap of size k** keeps the k largest elements; its root is the kth largest. O(n log k) time, O(k) space — better than sorting when k ≪ n.

```
nums = [3, 2, 1, 5, 6, 4], k = 2
heap of size 2: [3] → [2,3] → [3,5] → [5,6] → [5,6]
kth largest = 5
```

**Python**
```python
def kth_largest(nums, k):
    """LC 215 — kth largest element. Min-heap of size k keeps the k largest."""
    heap = nums[:k]
    heapq.heapify(heap)
    for x in nums[k:]:
        if x > heap[0]:
            heapq.heapreplace(heap, x)
    return heap[0]
```

**C++**
```cpp
int kthLargest(const vector<int>& nums, int k) {
    // Min-heap of size k keeps the k largest elements; top is the kth largest.
    priority_queue<int, vector<int>, greater<int>> minHeap;
    for (int x : nums) {
        minHeap.push(x);
        if ((int)minHeap.size() > k) minHeap.pop();
    }
    return minHeap.top();
}
```

**TypeScript**
```typescript
function kthLargest(nums: number[], k: number): number {
    const heap = new MinHeap();
    for (const x of nums) {
        heap.push(x);
        if (heap.size() > k) heap.pop();
    }
    return heap.peek();
}
```

### Pattern 2: Top K Frequent Elements — LC 347

Count frequencies, then keep the k most frequent in a **min-heap on frequency** — the smallest frequency is evicted first.

**Python**
```python
def top_k_frequent(nums, k):
    """LC 347 — k most frequent elements. Heap of (freq, value), size k."""
    counts = {}
    for x in nums:
        counts[x] = counts.get(x, 0) + 1
    # Min-heap on frequency: smallest freq is evicted first
    heap = []
    for value, freq in counts.items():
        heapq.heappush(heap, (freq, value))
        if len(heap) > k:
            heapq.heappop(heap)
    return [value for _, value in heap]
```

**C++**
```cpp
vector<int> topKFrequent(const vector<int>& nums, int k) {
    unordered_map<int, int> counts;
    for (int x : nums) counts[x]++;
    // Min-heap on frequency: smallest freq is evicted first
    priority_queue<pair<int, int>, vector<pair<int, int>>, greater<pair<int, int>>> minHeap;
    for (const auto& [value, freq] : counts) {
        minHeap.push({freq, value});
        if ((int)minHeap.size() > k) minHeap.pop();
    }
    vector<int> result;
    while (!minHeap.empty()) {
        result.push_back(minHeap.top().second);
        minHeap.pop();
    }
    return result;
}
```

**TypeScript**
```typescript
function topKFrequent(nums: number[], k: number): number[] {
    const counts = new Map<number, number>();
    for (const x of nums) counts.set(x, (counts.get(x) ?? 0) + 1);

    // Min-heap on frequency via a custom comparator is awkward with a bare heap;
    // store [freq, value] pairs and compare lexicographically on freq.
    const heap: [number, number][] = [];
    // ... heap push/pop helpers on the pair's first field (see heaps.ts) ...

    for (const [value, freq] of counts) {
        pushPair([freq, value]);
        if (heap.length > k) popPair();
    }
    return heap.map(pair => pair[1]);
}
```

### Pattern 3: Merge K Sorted Lists — LC 23

Push the head of each list into a min-heap; repeatedly pop the smallest, advance that list. O(n log k) where n is total elements and k is the number of lists.

**Python**
```python
def merge_k_sorted(lists):
    """LC 23 — merge k sorted linked-list heads. Heap of (value, list_idx, node)."""
    heap = []
    for i, lst in enumerate(lists):
        if lst is not None:
            heapq.heappush(heap, (lst.val, i, lst))

    result = []
    while heap:
        val, i, node = heapq.heappop(heap)
        result.append(val)
        if node.next is not None:
            heapq.heappush(heap, (node.next.val, i, node.next))
    return result
```

**C++**
```cpp
vector<int> mergeKSorted(const vector<ListNode*>& lists) {
    // Min-heap on (value, list index); the index breaks ties (no pointer compare).
    using Entry = pair<int, int>;
    priority_queue<Entry, vector<Entry>, greater<Entry>> minHeap;
    vector<ListNode*> cursors = lists;
    for (int i = 0; i < (int)cursors.size(); i++) {
        if (cursors[i]) minHeap.push({cursors[i]->val, i});
    }
    vector<int> result;
    while (!minHeap.empty()) {
        auto [val, i] = minHeap.top();
        minHeap.pop();
        result.push_back(val);
        cursors[i] = cursors[i]->next;
        if (cursors[i]) minHeap.push({cursors[i]->val, i});
    }
    return result;
}
```

**TypeScript**
```typescript
function mergeKSorted(lists: ListNode[]): number[] {
    // Min-heap of [value, listIndex]; index breaks ties (no pointer compare).
    const heap: [number, number][] = [];
    const cursors: (ListNode | null)[] = lists.slice();
    // ... heap push/pop helpers on the pair's first field (see heaps.ts) ...

    for (let i = 0; i < cursors.length; i++) {
        if (cursors[i]) pushEntry([cursors[i]!.val, i]);
    }
    const result: number[] = [];
    while (heap.length) {
        const [val, i] = popEntry();
        result.push(val);
        cursors[i] = cursors[i]!.next;
        if (cursors[i]) pushEntry([cursors[i]!.val, i]);
    }
    return result;
}
```

### Pattern 4: Find Median from Data Stream — LC 295

Two heaps: a **max-heap** for the left half and a **min-heap** for the right half, kept within one element of equal size. The median is at the boundary.

```
add 1 → low [1]  high []        → median 1
add 2 → low [1]  high [2]       → median 1.5
add 3 → low [2,1] high [3]      → median 2
add 4 → low [2,1] high [3,4]    → median 2.5
```

**Python**
```python
class MedianFinder:
    """LC 295 — running median. Max-heap (low) + min-heap (high)."""

    def __init__(self):
        self.low = []   # max-heap (store negatives): left half
        self.high = []  # min-heap: right half

    def add_num(self, num):
        heapq.heappush(self.low, -num)
        # Balance: low may have an element that belongs in high
        heapq.heappush(self.high, -heapq.heappop(self.low))
        if len(self.low) < len(self.high):
            heapq.heappush(self.low, -heapq.heappop(self.high))

    def find_median(self):
        if len(self.low) > len(self.high):
            return -self.low[0]
        return (-self.low[0] + self.high[0]) / 2
```

**C++**
```cpp
class MedianFinder {
public:
    void addNum(int num) {
        low.push(num);                       // max-heap: left half
        high.push(low.top());                // move the largest of low into high
        low.pop();
        if (low.size() < high.size()) {      // rebalance to equal sizes
            low.push(high.top());
            high.pop();
        }
    }

    double findMedian() {
        if (low.size() > high.size()) return low.top();
        return (low.top() + high.top()) / 2.0;
    }

private:
    priority_queue<int> low;                 // max-heap (default)
    priority_queue<int, vector<int>, greater<int>> high;  // min-heap
};
```

**TypeScript**
```typescript
class MedianFinder {
    // lowHeap: max-heap (negated values) for the left half; highHeap: right half.
    private highHeap = new MinHeap();
    private lowHeap = new MinHeap();

    addNum(num: number): void {
        this.lowHeap.push(-num);                          // into max-heap (negated)
        this.highHeap.push(-this.lowHeap.pop()!);         // move largest of low to high
        if (this.lowHeap.size() < this.highHeap.size()) {
            this.lowHeap.push(-this.highHeap.pop()!);     // rebalance
        }
    }

    findMedian(): number {
        if (this.lowHeap.size() > this.highHeap.size()) return -this.lowHeap.peek();
        return (-this.lowHeap.peek() + this.highHeap.peek()) / 2;
    }
}
```

### Pattern 5: K Closest Points to Origin — LC 973

**Max-heap of size k on distance**: when the heap exceeds k, pop the farthest. The heap holds the k closest.

**Python**
```python
def k_closest(points, k):
    """LC 973 — k points closest to origin. Max-heap of size k on distance."""
    heap = []  # (-dist, x, y) — negate to make a max-heap
    for x, y in points:
        dist = x * x + y * y
        heapq.heappush(heap, (-dist, x, y))
        if len(heap) > k:
            heapq.heappop(heap)
    return [[x, y] for _, x, y in heap]
```

**C++**
```cpp
vector<vector<int>> kClosest(const vector<vector<int>>& points, int k) {
    // Max-heap of size k on distance; pop the farthest when over capacity.
    priority_queue<pair<int, vector<int>>> maxHeap;
    for (const auto& p : points) {
        int dist = p[0] * p[0] + p[1] * p[1];
        maxHeap.push({dist, p});
        if ((int)maxHeap.size() > k) maxHeap.pop();
    }
    vector<vector<int>> result;
    while (!maxHeap.empty()) {
        result.push_back(maxHeap.top().second);
        maxHeap.pop();
    }
    return result;
}
```

**TypeScript**
```typescript
function kClosest(points: number[][], k: number): number[][] {
    // Max-heap of size k on distance: push (negated dist) into a min-heap.
    const heap: [number, number, number][] = [];  // [-dist, x, y]
    // ... heap push/pop helpers on the first field (see heaps.ts) ...

    for (const [x, y] of points) {
        const dist = x * x + y * y;
        pushT([-dist, x, y]);
        if (heap.length > k) popT();
    }
    return heap.map(([, x, y]) => [x, y]);
}
```

### Pattern 6: Last Stone Weight — LC 1046

Repeatedly take the two largest stones (max-heap), smash them, push back the difference. Classic "simulate with a heap" problem.

**Python**
```python
def last_stone_weight(stones):
    """LC 1046 — repeatedly smash the two heaviest stones."""
    heap = [-s for s in stones]
    heapq.heapify(heap)
    while len(heap) > 1:
        a = -heapq.heappop(heap)
        b = -heapq.heappop(heap)
        if a != b:
            heapq.heappush(heap, -(a - b))
    return -heap[0] if heap else 0
```

**C++**
```cpp
int lastStoneWeight(const vector<int>& stones) {
    priority_queue<int> maxHeap(stones.begin(), stones.end());
    while (maxHeap.size() > 1) {
        int a = maxHeap.top(); maxHeap.pop();
        int b = maxHeap.top(); maxHeap.pop();
        if (a != b) maxHeap.push(a - b);
    }
    return maxHeap.empty() ? 0 : maxHeap.top();
}
```

**TypeScript**
```typescript
function lastStoneWeight(stones: number[]): number {
    const heap = new MinHeap();
    for (const s of stones) heap.push(-s);  // max-heap via negation
    while (heap.size() > 1) {
        const a = -heap.pop()!;
        const b = -heap.pop()!;
        if (a !== b) heap.push(-(a - b));
    }
    return heap.size() ? -heap.peek() : 0;
}
```

---

## Heap vs BST vs Sorted Array

| Operation | Heap | BST (balanced) | Sorted array |
|-----------|------|----------------|--------------|
| Insert | **O(log n)** | O(log n) | O(n) |
| Extract min/max | **O(log n)** | O(log n) | O(1) (ends) |
| Peek min/max | **O(1)** | O(log n) | O(1) |
| Search | O(n) | **O(log n)** | **O(log n)** |
| Find kth | O(n) | **O(log n)** | **O(1)** |
| Range queries | ❌ | **O(log n + k)** | **O(log n + k)** |
| Merge | O(n) | O(n) | O(n) |
| Space | O(n), compact array | O(n), pointers | O(n) |

**Rule of thumb:** need the *extreme* (min/max) over and over → **heap**. Need search, kth, or ranges → **BST** (or sorted array).

---

## Time & Space Complexity

Let **n** = number of elements in the heap, **k** = heap size limit.

| Operation | Time |
|-----------|------|
| Peek | O(1) |
| Push | O(log n) |
| Pop | O(log n) |
| Replace | O(log n) |
| Heapify | O(n) |
| Heap sort | O(n log n) time, O(1) space |

| Pattern | Time | Space |
|---------|------|-------|
| Kth largest | O(n log k) | O(k) |
| Top K frequent | O(n log k) | O(n) (counts) |
| Merge K sorted | O(n log k) | O(k) |
| Median from stream | O(log n) per add | O(n) |
| K closest | O(n log k) | O(k) |
| Last stone weight | O(n log n) | O(n) |

---

## Quick Reference

### When to reach for a heap
- **Top-K / Kth element** (largest, smallest, most frequent, closest)
- **Streaming median** (two heaps)
- **Merge K sorted** structures
- **Dijkstra / Prim** (priority queue of frontier nodes)
- **Task scheduling / Huffman coding** (always pick the highest priority)

### When NOT to use a heap
- Need **search**, **kth**, or **range queries** → BST or sorted array
- Data is **static and small** → just sort it
- Need FIFO ordering → a queue, not a heap

### Common mistakes
1. **Forgetting the negation trick** — Python's `heapq` is min-only; a max-heap needs stored negatives
2. **O(n log n) heapify** — building by n pushes is slower than the O(n) `heapify`
3. **Searching a heap** — O(n); if you need search, use a different structure
4. **Tuple ordering surprises** — `(priority, item)` compares `item` on ties; include an index if order must be insertion-based
5. **Not popping after pushing** in the size-k pattern — the heap grows unbounded
6. **Kth vs top-K confusion** — kth largest is a *value* (the heap root); top-K is a *list* of k values

### Problems by difficulty

**Easy**: Kth Largest Element in a Stream (703), Last Stone Weight (1046), Relative Ranks (506)

**Medium**: Kth Largest Element (215), Top K Frequent Elements (347), K Closest Points to Origin (973), Merge K Sorted Lists (23), Find Median from Data Stream (295), Task Scheduler (621)

**Hard**: Find Median (stream, hard variants), Sliding Window Median (480), IPO (502), Minimum Cost to Hire K Workers (857)

---

## Interview Q&A

**Q1: Why is heapify O(n) and not O(n log n)?**
Most nodes sit near the bottom of the tree, so their sift-down is short. Summed over levels: roughly n/2 nodes sift ≤ 1 level, n/4 sift ≤ 2, etc. — a geometric series that converges to a constant times n. Only the root sifts a full log n, and there's just one of those.

**Q2: When is a heap better than a sorted array?**
Insert is O(log n) vs O(n) — heaps win when the workload is interleaved insert/extract (a live priority queue). Sorted arrays win for static data and for kth/range queries (binary search). Heaps win specifically when you repeatedly need *the extreme*.

**Q3: How do you get a max-heap in Python?**
`heapq` is min-only — store **negated values** (`-x`), then negate again on pop. For `(priority, item)` tuples, negate just the priority field. C++ gets a max-heap by default; for min-heap add `greater<int>`.

**Q4: How does the two-heap median trick stay correct?**
Invariant: `size(low) == size(high)` or `size(low) == size(high) + 1`, and every element in `low` ≤ every element in `high`. The "push to low, move the max to high, rebalance" sequence preserves both halves being sorted relative to each other. The median is `low`'s max (odd count) or the average of the two roots (even).

**Q5: What's the difference between a heap and a priority queue?**
A priority queue is the **abstract data type** ("pop returns highest priority"); a heap is the **implementation** (complete binary tree in an array). You could implement a priority queue with a sorted array or a BST — a heap is just the usual efficient choice.

**Q6: Why store `(priority, item)` tuples instead of custom comparators?**
The first element drives the heap, ties fall to the second — deterministic and cheap. If two items tie on priority and you want FIFO among ties, include an incrementing sequence number as the middle field: `(priority, seq, item)`.

**Q7: Dijkstra vs a plain queue — why does it need a heap?**
Dijkstra always extracts the *minimum-distance* frontier node. A plain queue can't give you the min in O(1); a heap gives extract-min in O(log n), making the whole algorithm O((V + E) log V) instead of O(V²) on dense graphs.

**Q8: Can a heap replace a balanced BST?**
No. Heaps can't search (O(n)), can't find the kth element, and can't answer range queries. BSTs do all of those in O(log n). Use a heap only when the sole need is repeated min/max extraction.

**Q9: What is the difference between `push`+`pop` and `replace`?**
`heapq.heapreplace(heap, x)` pops the root then pushes `x` in one O(log n) operation — two calls would be O(2 log n) and briefly violate the heap. Use it in the size-k pattern (Kth Largest) for a smaller constant factor.

**Q10: How would you sort with a heap?**
Heap sort: heapify O(n), then pop n times, writing each root to the end. O(n log n) time, O(1) extra space (in-place), but not stable. It's the answer to "sort with O(1) space" if you can't use the language's sort.

---

## Implementations

Full implementations available in:
- **Python**: `heaps/heaps.py`
- **C++**: `heaps/heaps.cpp`
- **TypeScript**: `heaps/heaps.ts`

### Running Python
```bash
python3 heaps/heaps.py
```

### Running C++
```bash
g++ -std=c++17 -Wall -o heaps heaps/heaps.cpp
./heaps
```
Note: The C++ file includes all necessary headers (`<iostream>`, `<string>`, `<vector>`, `<queue>`, `<unordered_map>`, `<algorithm>`, `<functional>`).

### Running TypeScript
```bash
npx ts-node heaps/heaps.ts
# Or compile first:
tsc --strict heaps/heaps.ts
node heaps.js
```

---

*Last Updated: August 2026*
