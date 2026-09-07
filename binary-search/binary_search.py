"""Binary Search — complete interview implementation (Python).

Run:  python3 binary-search/binary_search.py
"""


# ---------------------------------------------------------------------------
# Core patterns
# ---------------------------------------------------------------------------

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


# ---------------------------------------------------------------------------
# Tests
# ---------------------------------------------------------------------------

def expect(actual, expected, name):
    ok = actual == expected
    print(f"  [{'PASS' if ok else 'FAIL'}] {name}: got {actual}, expected {expected}")
    return ok


def main():
    all_pass = True

    print("== classic binary search ==")
    all_pass &= expect(binary_search([1, 2, 3, 4, 5, 6, 7, 8, 9], 5), 4, "find 5")
    all_pass &= expect(binary_search([1, 2, 3, 4, 5, 6, 7, 8, 9], 1), 0, "find first")
    all_pass &= expect(binary_search([1, 2, 3, 4, 5, 6, 7, 8, 9], 9), 8, "find last")
    all_pass &= expect(binary_search([1, 2, 3, 4, 5], 0), -1, "below range")
    all_pass &= expect(binary_search([], 5), -1, "empty array")

    print("== lower/upper bound ==")
    arr = [1, 2, 2, 2, 3, 4]
    all_pass &= expect(lower_bound(arr, 2), 1, "lower_bound 2")
    all_pass &= expect(upper_bound(arr, 2), 4, "upper_bound 2")
    all_pass &= expect(lower_bound(arr, 5), 6, "lower_bound past end")
    all_pass &= expect(upper_bound(arr, 0), 0, "upper_bound below start")
    all_pass &= expect(upper_bound(arr, 2) - lower_bound(arr, 2), 3, "count of 2")

    print("== search rotated ==")
    all_pass &= expect(search_rotated([4, 5, 6, 7, 0, 1, 2], 0), 4, "rotated find 0")
    all_pass &= expect(search_rotated([4, 5, 6, 7, 0, 1, 2], 3), -1, "rotated missing")
    all_pass &= expect(search_rotated([1], 1), 0, "single element")

    print("== search matrix ==")
    matrix = [[1, 3, 5, 7], [10, 11, 16, 20], [23, 30, 34, 60]]
    all_pass &= expect(search_matrix(matrix, 3), True, "matrix find 3")
    all_pass &= expect(search_matrix(matrix, 13), False, "matrix missing")

    print("== find peak ==")
    all_pass &= expect(nums_peak := find_peak([1, 2, 3, 1]), 2, "peak index 2")
    all_pass &= expect(nums_peak2 := find_peak([1, 2, 1, 3, 5, 6, 4]),
                       nums_peak2 in (1, 5) and nums_peak2, "peak in {1,5}")

    print("== kth smallest in matrix ==")
    kth = kth_smallest_in_matrix([[1, 5, 9], [10, 11, 13], [12, 13, 15]], 8)
    all_pass &= expect(kth, 13, "kth smallest 8 is 13")

    print("== min eating speed ==")
    all_pass &= expect(min_eating_speed([3, 6, 7, 11], 8), 4, "koko speed")
    all_pass &= expect(min_eating_speed([30, 11, 23, 4, 20], 5), 30, "koko speed 2")
    all_pass &= expect(min_eating_speed([30, 11, 23, 4, 20], 6), 23, "koko speed 3")

    print("== split array largest sum ==")
    all_pass &= expect(split_array_largest_sum([7, 2, 5, 10, 8], 2), 18, "split into 2")
    all_pass &= expect(split_array_largest_sum([1, 2, 3, 4, 5], 2), 9, "split into 2 small")

    print("== median of two sorted arrays ==")
    all_pass &= expect(find_median_sorted_arrays([1, 3], [2]), 2.0, "median [1,3],[2]")
    all_pass &= expect(find_median_sorted_arrays([1, 2], [3, 4]), 2.5, "median [1,2],[3,4]")

    print()
    print("ALL TESTS PASSED" if all_pass else "SOME TESTS FAILED")
    return 0 if all_pass else 1


if __name__ == "__main__":
    raise SystemExit(main())
