// Binary Search — complete interview implementation (C++17).
//
// Compile:  g++ -std=c++17 -Wall -Wextra -o binary_search binary-search/binary_search.cpp
// Run:      ./binary_search

#include <iostream>
#include <string>
#include <vector>
#include <algorithm>
#include <climits>

using namespace std;

// ---------------------------------------------------------------------------
// Core patterns
// ---------------------------------------------------------------------------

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

int findPeak(const vector<int>& nums) {
    int low = 0, high = (int)nums.size() - 1;
    while (low < high) {
        int mid = low + (high - low) / 2;
        if (nums[mid] < nums[mid + 1]) low = mid + 1;  // ascending → peak right
        else high = mid;                               // descending → peak at mid/left
    }
    return low;
}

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

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

static int allPass = 1;

void expectBool(bool actual, bool expected, const string& name) {
    bool ok = actual == expected;
    if (!ok) allPass = 0;
    cout << "  [" << (ok ? "PASS" : "FAIL") << "] " << name
         << ": got " << (actual ? "true" : "false")
         << ", expected " << (expected ? "true" : "false") << "\n";
}

void expectInt(int actual, int expected, const string& name) {
    bool ok = actual == expected;
    if (!ok) allPass = 0;
    cout << "  [" << (ok ? "PASS" : "FAIL") << "] " << name
         << ": got " << actual << ", expected " << expected << "\n";
}

void expectDouble(double actual, double expected, const string& name) {
    bool ok = abs(actual - expected) < 1e-9;
    if (!ok) allPass = 0;
    cout << "  [" << (ok ? "PASS" : "FAIL") << "] " << name
         << ": got " << actual << ", expected " << expected << "\n";
}

int main() {
    cout << "== classic binary search ==\n";
    expectInt(binarySearch({1, 2, 3, 4, 5, 6, 7, 8, 9}, 5), 4, "find 5");
    expectInt(binarySearch({1, 2, 3, 4, 5, 6, 7, 8, 9}, 1), 0, "find first");
    expectInt(binarySearch({1, 2, 3, 4, 5, 6, 7, 8, 9}, 9), 8, "find last");
    expectInt(binarySearch({1, 2, 3, 4, 5}, 0), -1, "below range");
    expectInt(binarySearch({}, 5), -1, "empty array");

    cout << "== lower/upper bound ==\n";
    vector<int> arr = {1, 2, 2, 2, 3, 4};
    expectInt(lowerBound(arr, 2), 1, "lower_bound 2");
    expectInt(upperBound(arr, 2), 4, "upper_bound 2");
    expectInt(lowerBound(arr, 5), 6, "lower_bound past end");
    expectInt(upperBound(arr, 0), 0, "upper_bound below start");
    expectInt(upperBound(arr, 2) - lowerBound(arr, 2), 3, "count of 2");

    cout << "== search rotated ==\n";
    expectInt(searchRotated({4, 5, 6, 7, 0, 1, 2}, 0), 4, "rotated find 0");
    expectInt(searchRotated({4, 5, 6, 7, 0, 1, 2}, 3), -1, "rotated missing");
    expectInt(searchRotated({1}, 1), 0, "single element");

    cout << "== search matrix ==\n";
    vector<vector<int>> matrix = {{1, 3, 5, 7}, {10, 11, 16, 20}, {23, 30, 34, 60}};
    expectBool(searchMatrix(matrix, 3), true, "matrix find 3");
    expectBool(searchMatrix(matrix, 13), false, "matrix missing");

    cout << "== find peak ==\n";
    expectInt(findPeak({1, 2, 3, 1}), 2, "peak index 2");
    int peak = findPeak({1, 2, 1, 3, 5, 6, 4});
    expectBool(peak == 1 || peak == 5, true, "peak in {1,5}");

    cout << "== kth smallest in matrix ==\n";
    expectInt(kthSmallestInMatrix({{1, 5, 9}, {10, 11, 13}, {12, 13, 15}}, 8), 13,
              "kth smallest 8 is 13");

    cout << "== min eating speed ==\n";
    expectInt(minEatingSpeed({3, 6, 7, 11}, 8), 4, "koko speed");
    expectInt(minEatingSpeed({30, 11, 23, 4, 20}, 5), 30, "koko speed 2");
    expectInt(minEatingSpeed({30, 11, 23, 4, 20}, 6), 23, "koko speed 3");

    cout << "== split array largest sum ==\n";
    expectInt(splitArrayLargestSum({7, 2, 5, 10, 8}, 2), 18, "split into 2");
    expectInt(splitArrayLargestSum({1, 2, 3, 4, 5}, 2), 9, "split into 2 small");

    cout << "== median of two sorted arrays ==\n";
    expectDouble(findMedianSortedArrays({1, 3}, {2}), 2.0, "median [1,3],[2]");
    expectDouble(findMedianSortedArrays({1, 2}, {3, 4}), 2.5, "median [1,2],[3,4]");

    cout << "\n" << (allPass ? "ALL TESTS PASSED" : "SOME TESTS FAILED") << "\n";
    return allPass ? 0 : 1;
}
