// Heaps & Priority Queues — complete interview implementation (C++17).
//
// Compile:  g++ -std=c++17 -Wall -Wextra -o heaps heaps/heaps.cpp
// Run:      ./heaps

#include <iostream>
#include <string>
#include <vector>
#include <queue>
#include <unordered_map>
#include <algorithm>
#include <functional>

using namespace std;

struct ListNode {
    int val;
    ListNode* next;
    ListNode(int x) : val(x), next(nullptr) {}
};

ListNode* listToNodes(const vector<int>& values) {
    ListNode* head = nullptr;
    for (auto it = values.rbegin(); it != values.rend(); ++it) {
        ListNode* node = new ListNode(*it);
        node->next = head;
        head = node;
    }
    return head;
}

// ---------------------------------------------------------------------------
// Interview patterns (C++ std::priority_queue covers the heap itself)
// ---------------------------------------------------------------------------

int kthLargest(const vector<int>& nums, int k) {
    // Min-heap of size k keeps the k largest elements; top is the kth largest.
    priority_queue<int, vector<int>, greater<int>> minHeap;
    for (int x : nums) {
        minHeap.push(x);
        if ((int)minHeap.size() > k) minHeap.pop();
    }
    return minHeap.top();
}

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

int lastStoneWeight(const vector<int>& stones) {
    priority_queue<int> maxHeap(stones.begin(), stones.end());
    while (maxHeap.size() > 1) {
        int a = maxHeap.top(); maxHeap.pop();
        int b = maxHeap.top(); maxHeap.pop();
        if (a != b) maxHeap.push(a - b);
    }
    return maxHeap.empty() ? 0 : maxHeap.top();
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

void expectVec(const vector<int>& actual, const vector<int>& expected, const string& name) {
    bool ok = actual == expected;
    if (!ok) allPass = 0;
    cout << "  [" << (ok ? "PASS" : "FAIL") << "] " << name << ": got [";
    for (size_t i = 0; i < actual.size(); i++) cout << (i ? ", " : "") << actual[i];
    cout << "], expected [";
    for (size_t i = 0; i < expected.size(); i++) cout << (i ? ", " : "") << expected[i];
    cout << "]\n";
}

int main() {
    cout << "== priority_queue basics ==\n";
    priority_queue<int> maxHeap;
    for (int x : {5, 3, 8, 1, 9}) maxHeap.push(x);
    expectInt(maxHeap.top(), 9, "max-heap top is largest");
    maxHeap.pop();
    expectInt(maxHeap.top(), 8, "max-heap top after pop");

    priority_queue<int, vector<int>, greater<int>> minHeap;
    for (int x : {5, 3, 8, 1, 9}) minHeap.push(x);
    expectInt(minHeap.top(), 1, "min-heap top is smallest");

    cout << "== kth largest ==\n";
    expectInt(kthLargest({3, 2, 1, 5, 6, 4}, 2), 5, "kth largest 2");
    expectInt(kthLargest({3, 2, 3, 1, 2, 4, 5, 5, 6}, 4), 4, "kth largest 4");

    cout << "== top k frequent ==\n";
    vector<int> top2 = topKFrequent({1, 1, 1, 2, 2, 3}, 2);
    sort(top2.begin(), top2.end());
    expectVec(top2, {1, 2}, "top k frequent");

    cout << "== merge k sorted ==\n";
    vector<ListNode*> lists = {listToNodes({1, 4, 5}), listToNodes({1, 3, 4}), listToNodes({2, 6})};
    expectVec(mergeKSorted(lists), {1, 1, 2, 3, 4, 4, 5, 6}, "merge k sorted lists");
    for (ListNode* head : lists) {
        while (head) { ListNode* next = head->next; delete head; head = next; }
    }

    cout << "== median finder ==\n";
    MedianFinder mf;
    mf.addNum(1); mf.addNum(2);
    expectDouble(mf.findMedian(), 1.5, "median of [1,2]");
    mf.addNum(3);
    expectDouble(mf.findMedian(), 2.0, "median of [1,2,3]");
    mf.addNum(4);
    expectDouble(mf.findMedian(), 2.5, "median of [1,2,3,4]");

    cout << "== k closest ==\n";
    vector<vector<int>> closest = kClosest({{1, 3}, {-2, 2}}, 1);
    sort(closest.begin(), closest.end());
    expectBool(closest.size() == 1 && closest[0][0] == -2 && closest[0][1] == 2,
               true, "k closest to origin");

    cout << "== last stone weight ==\n";
    expectInt(lastStoneWeight({2, 7, 4, 1, 8, 1}), 1, "last stone weight");

    cout << "\n" << (allPass ? "ALL TESTS PASSED" : "SOME TESTS FAILED") << "\n";
    return allPass ? 0 : 1;
}
