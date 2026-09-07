// Linked Lists — complete interview implementation (C++17).
//
// Compile:  g++ -std=c++17 -o linked_lists linked_lists/linked_lists.cpp
// Run:      ./linked_lists

#include <iostream>
#include <vector>
#include <memory>
#include <unordered_map>
#include <unordered_set>
#include <cstdlib>

using namespace std;

struct ListNode {
    int val;
    ListNode* next;
    ListNode(int x) : val(x), next(nullptr) {}
};

struct DoublyListNode {
    int val;
    DoublyListNode* prev;
    DoublyListNode* next;
    DoublyListNode(int x) : val(x), prev(nullptr), next(nullptr) {}
};

// ---------------------------------------------------------------------------
// Build & basic operations
// ---------------------------------------------------------------------------

ListNode* buildFromArray(const vector<int>& arr) {
    ListNode dummy(0);
    ListNode* current = &dummy;
    for (int val : arr) {
        current->next = new ListNode(val);
        current = current->next;
    }
    return dummy.next;
}

vector<int> traverse(ListNode* head) {
    vector<int> result;
    while (head) {
        result.push_back(head->val);
        head = head->next;
    }
    return result;
}

int getLength(ListNode* head) {
    int count = 0;
    while (head) { count++; head = head->next; }
    return count;
}

ListNode* insertAtHead(ListNode* head, int val) {
    ListNode* newHead = new ListNode(val);
    newHead->next = head;
    return newHead;
}

ListNode* insertAtTail(ListNode* head, int val) {
    ListNode* newNode = new ListNode(val);
    if (!head) return newNode;
    ListNode* current = head;
    while (current->next) current = current->next;
    current->next = newNode;
    return head;
}

ListNode* deleteValue(ListNode* head, int target) {
    ListNode dummy(0);
    dummy.next = head;
    ListNode* prev = &dummy;
    ListNode* current = head;
    while (current) {
        if (current->val == target) {
            prev->next = current->next;
            delete current;
            return dummy.next;
        }
        prev = current;
        current = current->next;
    }
    return dummy.next;
}

// ---------------------------------------------------------------------------
// Two pointer techniques
// ---------------------------------------------------------------------------

ListNode* removeNthFromEnd(ListNode* head, int n) {
    ListNode dummy(0);
    dummy.next = head;
    ListNode* fast = &dummy;
    ListNode* slow = &dummy;
    for (int i = 0; i < n + 1; i++) fast = fast->next;
    while (fast) {
        fast = fast->next;
        slow = slow->next;
    }
    slow->next = slow->next->next;
    return dummy.next;
}

ListNode* middleNode(ListNode* head) {
    ListNode* slow = head;
    ListNode* fast = head;
    while (fast && fast->next) {
        slow = slow->next;
        fast = fast->next->next;
    }
    return slow;
}

bool isPalindrome(ListNode* head) {
    ListNode* slow = head;
    ListNode* fast = head;
    while (fast && fast->next) {
        slow = slow->next;
        fast = fast->next->next;
    }
    ListNode* prev = nullptr;
    while (slow) {
        ListNode* nextNode = slow->next;
        slow->next = prev;
        prev = slow;
        slow = nextNode;
    }
    ListNode* left = head;
    ListNode* right = prev;
    while (right) {
        if (left->val != right->val) return false;
        left = left->next;
        right = right->next;
    }
    return true;
}

// ---------------------------------------------------------------------------
// Fast & slow pointer (Floyd's algorithm)
// ---------------------------------------------------------------------------

bool hasCycle(ListNode* head) {
    ListNode* slow = head;
    ListNode* fast = head;
    while (fast && fast->next) {
        slow = slow->next;
        fast = fast->next->next;
        if (slow == fast) return true;
    }
    return false;
}

bool hasCycleHash(ListNode* head) {
    unordered_set<ListNode*> seen;
    while (head) {
        if (seen.count(head)) return true;
        seen.insert(head);
        head = head->next;
    }
    return false;
}

ListNode* detectCycleStart(ListNode* head) {
    ListNode* slow = head;
    ListNode* fast = head;
    while (fast && fast->next) {
        slow = slow->next;
        fast = fast->next->next;
        if (slow == fast) {
            slow = head;
            while (slow != fast) {
                slow = slow->next;
                fast = fast->next;
            }
            return slow;
        }
    }
    return nullptr;
}

// ---------------------------------------------------------------------------
// Reversing
// ---------------------------------------------------------------------------

ListNode* reverseList(ListNode* head) {
    ListNode* prev = nullptr;
    ListNode* current = head;
    while (current) {
        ListNode* nextNode = current->next;
        current->next = prev;
        prev = current;
        current = nextNode;
    }
    return prev;
}

ListNode* reverseListRecursive(ListNode* head) {
    if (!head || !head->next) return head;
    ListNode* newHead = reverseListRecursive(head->next);
    head->next->next = head;
    head->next = nullptr;
    return newHead;
}

ListNode* reverseBetween(ListNode* head, int left, int right) {
    ListNode dummy(0);
    dummy.next = head;
    ListNode* prev = &dummy;
    for (int i = 0; i < left - 1; i++) prev = prev->next;
    ListNode* current = prev->next;
    for (int i = 0; i < right - left; i++) {
        ListNode* nextNode = current->next;
        current->next = nextNode->next;
        nextNode->next = prev->next;
        prev->next = nextNode;
    }
    return dummy.next;
}

ListNode* reverseKGroup(ListNode* head, int k) {
    ListNode dummy(0);
    dummy.next = head;
    ListNode* groupPrev = &dummy;
    while (true) {
        ListNode* kth = groupPrev;
        for (int i = 0; i < k; i++) {
            kth = kth->next;
            if (!kth) return dummy.next;
        }
        ListNode* groupNext = kth->next;
        ListNode* first = groupPrev->next;  // becomes the tail of the reversed group
        ListNode* prev = kth->next;
        ListNode* current = first;
        while (current != groupNext) {
            ListNode* nextNode = current->next;
            current->next = prev;
            prev = current;
            current = nextNode;
        }
        groupPrev->next = prev;
        groupPrev = first;
    }
}

// ---------------------------------------------------------------------------
// Merge operations
// ---------------------------------------------------------------------------

ListNode* mergeTwoLists(ListNode* l1, ListNode* l2) {
    ListNode dummy(0);
    ListNode* current = &dummy;
    while (l1 && l2) {
        if (l1->val <= l2->val) {
            current->next = l1;
            l1 = l1->next;
        } else {
            current->next = l2;
            l2 = l2->next;
        }
        current = current->next;
    }
    current->next = l1 ? l1 : l2;
    return dummy.next;
}

ListNode* mergeKLists(vector<ListNode*>& lists) {
    if (lists.empty()) return nullptr;
    int step = 1;
    while (step < lists.size()) {
        for (int i = 0; i + step < lists.size(); i += step * 2) {
            lists[i] = mergeTwoLists(lists[i], lists[i + step]);
        }
        step *= 2;
    }
    return lists[0];
}

ListNode* sortList(ListNode* head) {
    if (!head || !head->next) return head;
    ListNode* slow = head;
    ListNode* fast = head->next;
    while (fast && fast->next) {
        slow = slow->next;
        fast = fast->next->next;
    }
    ListNode* right = sortList(slow->next);
    slow->next = nullptr;
    ListNode* left = sortList(head);
    return mergeTwoLists(left, right);
}

// ---------------------------------------------------------------------------
// Common patterns
// ---------------------------------------------------------------------------

ListNode* getIntersectionNode(ListNode* headA, ListNode* headB) {
    int lenA = 0, lenB = 0;
    for (ListNode* a = headA; a; a = a->next) lenA++;
    for (ListNode* b = headB; b; b = b->next) lenB++;
    ListNode* a = headA;
    ListNode* b = headB;
    for (int i = 0; i < abs(lenA - lenB); i++) {
        if (lenA > lenB) a = a->next;
        else b = b->next;
    }
    while (a && b) {
        if (a == b) return a;
        a = a->next;
        b = b->next;
    }
    return nullptr;
}

ListNode* getIntersectionNodeTrick(ListNode* headA, ListNode* headB) {
    ListNode* a = headA;
    ListNode* b = headB;
    while (a != b) {
        a = a ? a->next : headB;
        b = b ? b->next : headA;
    }
    return a;
}

ListNode* deleteDuplicates(ListNode* head) {
    ListNode* current = head;
    while (current && current->next) {
        if (current->val == current->next->val) {
            current->next = current->next->next;
        } else {
            current = current->next;
        }
    }
    return head;
}

ListNode* addTwoNumbers(ListNode* l1, ListNode* l2) {
    ListNode dummy(0);
    ListNode* current = &dummy;
    int carry = 0;
    while (l1 || l2 || carry) {
        int sum = carry;
        if (l1) { sum += l1->val; l1 = l1->next; }
        if (l2) { sum += l2->val; l2 = l2->next; }
        carry = sum / 10;
        current->next = new ListNode(sum % 10);
        current = current->next;
    }
    return dummy.next;
}

ListNode* rotateRight(ListNode* head, int k) {
    if (!head || !head->next) return head;
    int length = 1;
    ListNode* tail = head;
    while (tail->next) {
        tail = tail->next;
        length++;
    }
    tail->next = head;
    k = k % length;
    for (int i = 0; i < length - k; i++) tail = tail->next;
    ListNode* newHead = tail->next;
    tail->next = nullptr;
    return newHead;
}

// ---------------------------------------------------------------------------
// LRU cache
// ---------------------------------------------------------------------------

class LRUCache {
public:
    struct Node {
        int key, val;
        Node* prev;
        Node* next;
        Node(int k, int v) : key(k), val(v), prev(nullptr), next(nullptr) {}
    };

    LRUCache(int capacity) : capacity(capacity) {
        head = new Node(0, 0);
        tail = new Node(0, 0);
        head->next = tail;
        tail->prev = head;
    }

    int get(int key) {
        if (!cache.count(key)) return -1;
        Node* node = cache[key];
        remove(node);
        addToHead(node);
        return node->val;
    }

    void put(int key, int value) {
        if (cache.count(key)) {
            Node* node = cache[key];
            node->val = value;
            remove(node);
            addToHead(node);
        } else {
            Node* node = new Node(key, value);
            cache[key] = node;
            addToHead(node);
            if (cache.size() > capacity) {
                Node* lru = tail->prev;
                remove(lru);
                cache.erase(lru->key);
                delete lru;
            }
        }
    }

private:
    int capacity;
    unordered_map<int, Node*> cache;
    Node* head;
    Node* tail;

    void remove(Node* node) {
        node->prev->next = node->next;
        node->next->prev = node->prev;
    }

    void addToHead(Node* node) {
        node->next = head->next;
        node->prev = head;
        head->next->prev = node;
        head->next = node;
    }
};

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

bool expect(vector<int> actual, vector<int> expected, const string& name) {
    bool ok = actual == expected;
    cout << "  [" << (ok ? "PASS" : "FAIL") << "] " << name;
    if (!ok) {
        cout << ": got {";
        for (int v : actual) cout << v << ",";
        cout << "} expected {";
        for (int v : expected) cout << v << ",";
        cout << "}";
    }
    cout << "\n";
    return ok;
}

bool expectInt(int actual, int expected, const string& name) {
    bool ok = actual == expected;
    cout << "  [" << (ok ? "PASS" : "FAIL") << "] " << name
         << ": got " << actual << ", expected " << expected << "\n";
    return ok;
}

bool expectBool(bool actual, bool expected, const string& name) {
    bool ok = actual == expected;
    cout << "  [" << (ok ? "PASS" : "FAIL") << "] " << name
         << ": got " << (actual ? "true" : "false")
         << ", expected " << (expected ? "true" : "false") << "\n";
    return ok;
}

int main() {
    bool allPass = true;

    cout << "== build / traverse ==\n";
    ListNode* head = buildFromArray({1, 2, 3, 4, 5});
    allPass &= expect(traverse(head), {1, 2, 3, 4, 5}, "build + traverse");
    allPass &= expectInt(getLength(head), 5, "length");

    cout << "== insert / delete ==\n";
    head = insertAtHead(head, 0);
    allPass &= expect(traverse(head), {0, 1, 2, 3, 4, 5}, "insert at head");
    head = insertAtTail(head, 6);
    allPass &= expect(traverse(head), {0, 1, 2, 3, 4, 5, 6}, "insert at tail");
    head = deleteValue(head, 0);
    allPass &= expect(traverse(head), {1, 2, 3, 4, 5, 6}, "delete head");
    head = deleteValue(head, 4);
    allPass &= expect(traverse(head), {1, 2, 3, 5, 6}, "delete middle");

    cout << "== two pointers ==\n";
    head = buildFromArray({1, 2, 3, 4, 5});
    allPass &= expectInt(middleNode(head)->val, 3, "middle node (odd)");
    ListNode* headEven = buildFromArray({1, 2, 3, 4});
    allPass &= expectInt(middleNode(headEven)->val, 3, "middle node (even)");
    head = buildFromArray({1, 2, 3, 4, 5});
    head = removeNthFromEnd(head, 2);
    allPass &= expect(traverse(head), {1, 2, 3, 5}, "remove 2nd from end");
    allPass &= expectBool(isPalindrome(buildFromArray({1, 2, 3, 2, 1})), true, "palindrome true");
    allPass &= expectBool(isPalindrome(buildFromArray({1, 2, 3})), false, "palindrome false");

    cout << "== cycles ==\n";
    ListNode* a = buildFromArray({1, 2, 3, 4, 5});
    allPass &= expectBool(hasCycle(a), false, "no cycle");
    allPass &= expectBool(hasCycleHash(a), false, "no cycle (hash)");
    a->next->next->next->next->next = a->next->next;  // 5 -> 3, cycle start = 3
    allPass &= expectBool(hasCycle(a), true, "cycle exists");
    allPass &= expectInt(detectCycleStart(a)->val, 3, "cycle start");

    cout << "== reversing ==\n";
    head = buildFromArray({1, 2, 3, 4, 5});
    allPass &= expect(traverse(reverseList(head)), {5, 4, 3, 2, 1}, "reverse iterative");
    head = buildFromArray({1, 2, 3, 4, 5});
    allPass &= expect(traverse(reverseListRecursive(head)), {5, 4, 3, 2, 1}, "reverse recursive");
    head = buildFromArray({1, 2, 3, 4, 5});
    allPass &= expect(traverse(reverseBetween(head, 2, 4)), {1, 4, 3, 2, 5}, "reverse between");
    head = buildFromArray({1, 2, 3, 4, 5});
    allPass &= expect(traverse(reverseKGroup(head, 2)), {2, 1, 4, 3, 5}, "reverse k group");

    cout << "== merging ==\n";
    ListNode* l1 = buildFromArray({1, 3, 5});
    ListNode* l2 = buildFromArray({2, 4, 6});
    allPass &= expect(traverse(mergeTwoLists(l1, l2)), {1, 2, 3, 4, 5, 6}, "merge two");
    vector<ListNode*> lists = {buildFromArray({1, 4, 5}), buildFromArray({1, 3, 4}), buildFromArray({2, 6})};
    allPass &= expect(traverse(mergeKLists(lists)), {1, 1, 2, 3, 4, 4, 5, 6}, "merge k");
    head = buildFromArray({4, 2, 1, 3});
    allPass &= expect(traverse(sortList(head)), {1, 2, 3, 4}, "sort list");

    cout << "== intersection ==\n";
    ListNode* common = buildFromArray({8, 9, 10});
    ListNode* listA = buildFromArray({1, 2, 3});
    ListNode* listB = buildFromArray({4, 5});
    ListNode* tailA = listA;
    ListNode* tailB = listB;
    while (tailA->next) tailA = tailA->next;
    while (tailB->next) tailB = tailB->next;
    tailA->next = common;
    tailB->next = common;
    allPass &= expectInt(getIntersectionNode(listA, listB)->val, 8, "intersection");
    ListNode* listA2 = buildFromArray({1, 2, 3});
    ListNode* listB2 = buildFromArray({4, 5});
    tailA = listA2;
    tailB = listB2;
    while (tailA->next) tailA = tailA->next;
    while (tailB->next) tailB = tailB->next;
    tailA->next = common;
    tailB->next = common;
    allPass &= expectInt(getIntersectionNodeTrick(listA2, listB2)->val, 8, "intersection trick");
    allPass &= expectInt(getIntersectionNode(buildFromArray({1}), buildFromArray({2})) == nullptr ? -1 : 0, -1,
                         "no intersection");

    cout << "== duplicates / add / rotate ==\n";
    allPass &= expect(traverse(deleteDuplicates(buildFromArray({1, 1, 2, 3, 3}))), {1, 2, 3}, "delete duplicates");
    ListNode* n1 = buildFromArray({2, 4, 3});
    ListNode* n2 = buildFromArray({5, 6, 4});
    allPass &= expect(traverse(addTwoNumbers(n1, n2)), {7, 0, 8}, "add two numbers");
    allPass &= expect(traverse(rotateRight(buildFromArray({1, 2, 3, 4, 5}), 2)), {4, 5, 1, 2, 3}, "rotate right");

    cout << "== LRU cache ==\n";
    LRUCache cache(2);
    cache.put(1, 1);
    cache.put(2, 2);
    allPass &= expectInt(cache.get(1), 1, "lru get 1");
    cache.put(3, 3);  // evicts 2
    allPass &= expectInt(cache.get(2), -1, "lru evicted 2");
    cache.put(4, 4);  // evicts 1
    allPass &= expectInt(cache.get(1), -1, "lru evicted 1");
    allPass &= expectInt(cache.get(3), 3, "lru get 3");
    allPass &= expectInt(cache.get(4), 4, "lru get 4");

    cout << "\n" << (allPass ? "ALL TESTS PASSED" : "SOME TESTS FAILED") << "\n";
    return allPass ? 0 : 1;
}
