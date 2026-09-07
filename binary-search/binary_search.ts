// Binary Search — complete interview implementation (TypeScript).
//
// Run:      npx ts-node binary-search/binary_search.ts
// Or:       tsc --strict binary-search/binary_search.ts && node binary_search.js

declare const process: { exit(code?: number): void };

// ---------------------------------------------------------------------------
// Core patterns
// ---------------------------------------------------------------------------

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

function findPeak(nums: number[]): number {
    let low = 0, high = nums.length - 1;
    while (low < high) {
        const mid = low + Math.floor((high - low) / 2);
        if (nums[mid] < nums[mid + 1]) low = mid + 1;  // ascending → peak right
        else high = mid;                               // descending → peak at mid/left
    }
    return low;
}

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

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

let allPass = true;

function expect(actual: unknown, expected: unknown, name: string): void {
    const ok = JSON.stringify(actual) === JSON.stringify(expected);
    if (!ok) allPass = false;
    console.log(`  [${ok ? 'PASS' : 'FAIL'}] ${name}: got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`);
}

console.log('== classic binary search ==');
expect(binarySearch([1, 2, 3, 4, 5, 6, 7, 8, 9], 5), 4, 'find 5');
expect(binarySearch([1, 2, 3, 4, 5, 6, 7, 8, 9], 1), 0, 'find first');
expect(binarySearch([1, 2, 3, 4, 5, 6, 7, 8, 9], 9), 8, 'find last');
expect(binarySearch([1, 2, 3, 4, 5], 0), -1, 'below range');
expect(binarySearch([], 5), -1, 'empty array');

console.log('== lower/upper bound ==');
const arr = [1, 2, 2, 2, 3, 4];
expect(lowerBound(arr, 2), 1, 'lower_bound 2');
expect(upperBound(arr, 2), 4, 'upper_bound 2');
expect(lowerBound(arr, 5), 6, 'lower_bound past end');
expect(upperBound(arr, 0), 0, 'upper_bound below start');
expect(upperBound(arr, 2) - lowerBound(arr, 2), 3, 'count of 2');

console.log('== search rotated ==');
expect(searchRotated([4, 5, 6, 7, 0, 1, 2], 0), 4, 'rotated find 0');
expect(searchRotated([4, 5, 6, 7, 0, 1, 2], 3), -1, 'rotated missing');
expect(searchRotated([1], 1), 0, 'single element');

console.log('== search matrix ==');
const matrix = [[1, 3, 5, 7], [10, 11, 16, 20], [23, 30, 34, 60]];
expect(searchMatrix(matrix, 3), true, 'matrix find 3');
expect(searchMatrix(matrix, 13), false, 'matrix missing');

console.log('== find peak ==');
expect(findPeak([1, 2, 3, 1]), 2, 'peak index 2');
const peak = findPeak([1, 2, 1, 3, 5, 6, 4]);
expect(peak === 1 || peak === 5, true, 'peak in {1,5}');

console.log('== kth smallest in matrix ==');
expect(kthSmallestInMatrix([[1, 5, 9], [10, 11, 13], [12, 13, 15]], 8), 13, 'kth smallest 8 is 13');

console.log('== min eating speed ==');
expect(minEatingSpeed([3, 6, 7, 11], 8), 4, 'koko speed');
expect(minEatingSpeed([30, 11, 23, 4, 20], 5), 30, 'koko speed 2');
expect(minEatingSpeed([30, 11, 23, 4, 20], 6), 23, 'koko speed 3');

console.log('== split array largest sum ==');
expect(splitArrayLargestSum([7, 2, 5, 10, 8], 2), 18, 'split into 2');
expect(splitArrayLargestSum([1, 2, 3, 4, 5], 2), 9, 'split into 2 small');

console.log('== median of two sorted arrays ==');
expect(findMedianSortedArrays([1, 3], [2]), 2, 'median [1,3],[2]');
expect(findMedianSortedArrays([1, 2], [3, 4]), 2.5, 'median [1,2],[3,4]');

console.log('');
console.log(allPass ? 'ALL TESTS PASSED' : 'SOME TESTS FAILED');
process.exit(allPass ? 0 : 1);
