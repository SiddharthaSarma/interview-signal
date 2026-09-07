"""Heaps & Priority Queues — complete interview implementation (Python).

Run:  python3 heaps/heaps.py
"""

import heapq


# ---------------------------------------------------------------------------
# Core data structures
# ---------------------------------------------------------------------------

class MinHeap:
    """Binary min-heap implemented from scratch over a Python list.

    Children of node i: 2*i+1 and 2*i+2. Parent of node i: (i-1)//2.
    """

    def __init__(self):
        self._data = []

    def push(self, x):
        self._data.append(x)
        self._sift_up(len(self._data) - 1)

    def pop(self):
        if not self._data:
            raise IndexError("pop from empty heap")
        top = self._data[0]
        last = self._data.pop()
        if self._data:
            self._data[0] = last
            self._sift_down(0)
        return top

    def peek(self):
        return self._data[0]

    def size(self):
        return len(self._data)

    def _sift_up(self, i):
        while i > 0:
            parent = (i - 1) // 2
            if self._data[parent] <= self._data[i]:
                break
            self._data[parent], self._data[i] = self._data[i], self._data[parent]
            i = parent

    def _sift_down(self, i):
        n = len(self._data)
        while True:
            left, right = 2 * i + 1, 2 * i + 2
            smallest = i
            if left < n and self._data[left] < self._data[smallest]:
                smallest = left
            if right < n and self._data[right] < self._data[smallest]:
                smallest = right
            if smallest == i:
                break
            self._data[smallest], self._data[i] = self._data[i], self._data[smallest]
            i = smallest


class MaxHeap:
    """Binary max-heap from scratch (mirror of MinHeap with reversed comparisons)."""

    def __init__(self):
        self._data = []

    def push(self, x):
        self._data.append(x)
        self._sift_up(len(self._data) - 1)

    def pop(self):
        if not self._data:
            raise IndexError("pop from empty heap")
        top = self._data[0]
        last = self._data.pop()
        if self._data:
            self._data[0] = last
            self._sift_down(0)
        return top

    def peek(self):
        return self._data[0]

    def size(self):
        return len(self._data)

    def _sift_up(self, i):
        while i > 0:
            parent = (i - 1) // 2
            if self._data[parent] >= self._data[i]:
                break
            self._data[parent], self._data[i] = self._data[i], self._data[parent]
            i = parent

    def _sift_down(self, i):
        n = len(self._data)
        while True:
            left, right = 2 * i + 1, 2 * i + 2
            largest = i
            if left < n and self._data[left] > self._data[largest]:
                largest = left
            if right < n and self._data[right] > self._data[largest]:
                largest = right
            if largest == i:
                break
            self._data[largest], self._data[i] = self._data[i], self._data[largest]
            i = largest


class ListNode:
    def __init__(self, val=0, next=None):
        self.val = val
        self.next = next


def _list_to_nodes(values):
    """Build a linked list from a list of values (for tests)."""
    head = None
    for v in reversed(values):
        head = ListNode(v, head)
    return head


# ---------------------------------------------------------------------------
# Interview patterns
# ---------------------------------------------------------------------------

def kth_largest(nums, k):
    """LC 215 — kth largest element. Min-heap of size k keeps the k largest."""
    heap = nums[:k]
    heapq.heapify(heap)
    for x in nums[k:]:
        if x > heap[0]:
            heapq.heapreplace(heap, x)
    return heap[0]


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


def k_closest(points, k):
    """LC 973 — k points closest to origin. Max-heap of size k on distance."""
    heap = []  # (-dist, x, y) — negate to make a max-heap
    for x, y in points:
        dist = x * x + y * y
        heapq.heappush(heap, (-dist, x, y))
        if len(heap) > k:
            heapq.heappop(heap)
    return [[x, y] for _, x, y in heap]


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


# ---------------------------------------------------------------------------
# Tests
# ---------------------------------------------------------------------------

def expect(actual, expected, name):
    ok = actual == expected
    print(f"  [{'PASS' if ok else 'FAIL'}] {name}: got {actual}, expected {expected}")
    return ok


def main():
    all_pass = True

    print("== MinHeap from scratch ==")
    mh = MinHeap()
    for x in (5, 3, 8, 1, 9, 2):
        mh.push(x)
    popped = [mh.pop() for _ in range(mh.size())]
    all_pass &= expect(popped, [1, 2, 3, 5, 8, 9], "min-heap pops sorted ascending")
    all_pass &= expect(mh.size(), 0, "min-heap empty after pops")

    print("== MaxHeap from scratch ==")
    xh = MaxHeap()
    for x in (5, 3, 8, 1, 9, 2):
        xh.push(x)
    popped = [xh.pop() for _ in range(xh.size())]
    all_pass &= expect(popped, [9, 8, 5, 3, 2, 1], "max-heap pops sorted descending")

    print("== kth largest ==")
    all_pass &= expect(kth_largest([3, 2, 1, 5, 6, 4], 2), 5, "kth largest 2")
    all_pass &= expect(kth_largest([3, 2, 3, 1, 2, 4, 5, 5, 6], 4), 4, "kth largest 4")

    print("== top k frequent ==")
    all_pass &= expect(sorted(top_k_frequent([1, 1, 1, 2, 2, 3], 2)),
                       [1, 2], "top k frequent")

    print("== merge k sorted ==")
    lists = [_list_to_nodes([1, 4, 5]), _list_to_nodes([1, 3, 4]), _list_to_nodes([2, 6])]
    all_pass &= expect(merge_k_sorted(lists),
                       [1, 1, 2, 3, 4, 4, 5, 6], "merge k sorted lists")

    print("== median finder ==")
    mf = MedianFinder()
    for x in (1, 2):
        mf.add_num(x)
    all_pass &= expect(mf.find_median(), 1.5, "median of [1,2]")
    mf.add_num(3)
    all_pass &= expect(mf.find_median(), 2.0, "median of [1,2,3]")
    mf.add_num(4)
    all_pass &= expect(mf.find_median(), 2.5, "median of [1,2,3,4]")

    print("== k closest ==")
    all_pass &= expect(sorted(k_closest([[1, 3], [-2, 2]], 1)),
                       [[-2, 2]], "k closest to origin")

    print("== last stone weight ==")
    all_pass &= expect(last_stone_weight([2, 7, 4, 1, 8, 1]), 1, "last stone weight")

    print()
    print("ALL TESTS PASSED" if all_pass else "SOME TESTS FAILED")
    return 0 if all_pass else 1


if __name__ == "__main__":
    raise SystemExit(main())
