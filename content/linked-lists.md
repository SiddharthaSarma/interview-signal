# Linked Lists — Complete Interview Guide

## Table of Contents
1. [What is a Linked List?](#what-is-a-linked-list)
2. [Node Structure](#node-structure)
3. [Singly vs Doubly vs Circular](#singly-vs-doubly-vs-circular)
4. [Linked List vs Array](#linked-list-vs-array)
5. [Basic Operations](#basic-operations)
6. [Two Pointer Techniques](#two-pointer-techniques)
7. [Fast & Slow Pointer (Floyd's Algorithm)](#fast--slow-pointer-floyds-algorithm)
8. [Reversing a Linked List](#reversing-a-linked-list)
9. [Cycle Detection](#cycle-detection)
10. [Merge Operations](#merge-operations)
11. [Common Patterns & Problems](#common-patterns--problems)
12. [Time & Space Complexity](#time--space-complexity)
13. [Quick Reference](#quick-reference)
14. [Implementations](#implementations)

---

## What is a Linked List?

A **linked list** is a linear data structure where elements (called **nodes**) are stored in non-contiguous memory and connected via **pointers/references**. Each node holds data plus a pointer to the next node.

```
Memory layout (non-contiguous):

  [data|next] ──▶ [data|next] ──▶ [data|next] ──▶ null
     node1          node2          node3
     addr: 0x100    addr: 0x500    addr: 0x200
```

**Why it matters in interviews:**
- Insertions/deletions at the head are **O(1)** — no shifting like arrays
- Random access is **O(n)** — no index-based lookup
- The **pointer manipulation** (dangling pointers, null handling) is the #1 source of interview bugs

### Visual Example

```mermaid
flowchart LR
    N1["1"] --> N2["2"] --> N3["3"] --> N4["4"] --> NULL["null"]
```

This represents `head → 1 → 2 → 3 → 4 → null`.

---

## Node Structure

### Singly Linked List Node

**Python**
```python
class ListNode:
    def __init__(self, val=0, next=None):
        self.val = val
        self.next = next
```

**C++**
```cpp
#include <memory>

struct ListNode {
    int val;
    ListNode* next;
    ListNode(int x) : val(x), next(nullptr) {}
};
```

**TypeScript**
```typescript
class ListNode {
    val: number;
    next: ListNode | null;
    constructor(val: number, next: ListNode | null = null) {
        this.val = val;
        this.next = next;
    }
}
```

### Doubly Linked List Node

**Python**
```python
class DoublyListNode:
    def __init__(self, val=0, prev=None, next=None):
        self.val = val
        self.prev = prev
        self.next = next
```

**C++**
```cpp
struct DoublyListNode {
    int val;
    DoublyListNode* prev;
    DoublyListNode* next;
    DoublyListNode(int x) : val(x), prev(nullptr), next(nullptr) {}
};
```

**TypeScript**
```typescript
class DoublyListNode {
    val: number;
    prev: DoublyListNode | null;
    next: DoublyListNode | null;
    constructor(val: number, prev: DoublyListNode | null = null, next: DoublyListNode | null = null) {
        this.val = val;
        this.prev = prev;
        this.next = next;
    }
}
```

---

## Singly vs Doubly vs Circular

```mermaid
flowchart LR
    subgraph Singly["Singly Linked List"]
        S1["1"] --> S2["2"] --> S3["3"] --> S0["null"]
    end
    subgraph Doubly["Doubly Linked List"]
        D1["1"] <--> D2["2"] <--> D3["3"]
    end
    subgraph Circular["Circular Linked List"]
        C1["1"] --> C2["2"] --> C3["3"] --> C1
    end
```

| Feature | Singly | Doubly | Circular |
|---------|--------|--------|----------|
| **Next pointer** | ✅ | ✅ | ✅ |
| **Prev pointer** | ❌ | ✅ | ❌ (singly circular) |
| **Traverse backward** | ❌ | ✅ | ❌ (unless doubly circular) |
| **Memory per node** | 1 pointer | 2 pointers | 1 pointer |
| **Delete node given only the node** | Hard (need prev) | Easy | Hard |
| **Tail → head** | ❌ | ❌ | ✅ |
| **Use case** | Most interview problems | LRU cache, browser history | Round-robin scheduling |

### When to use which
- **Singly**: standard interview default — most problems are built on it
- **Doubly**: when you need backward traversal or O(1) deletion given a node (LRU cache)
- **Circular**: round-robin, playlists, when the tail must connect back to the head

---

## Linked List vs Array

| Aspect | Array | Linked List |
|--------|-------|-------------|
| **Memory** | Contiguous | Non-contiguous |
| **Access by index** | O(1) | O(n) |
| **Insert at head** | O(n) (shift) | O(1) |
| **Insert at tail** | O(1) amortized | O(n) (need to find tail) |
| **Delete at head** | O(n) | O(1) |
| **Search** | O(n) | O(n) |
| **Cache locality** | Excellent | Poor (pointer chasing) |
| **Extra memory per element** | None | 1–2 pointers |
| **Resizing** | Costly (copy) | Trivial (add nodes) |

**Interview line:** *"Arrays win on random access and cache locality; linked lists win on head insertions/deletions. The moment you index often or need cache-friendly iteration, prefer arrays."*

---

## Basic Operations

### 1. Traversal

**Python**
```python
def traverse(head):
    result = []
    current = head
    while current:
        result.append(current.val)
        current = current.next
    return result

def get_length(head):
    count = 0
    while head:
        count += 1
        head = head.next
    return count
```

**C++**
```cpp
#include <vector>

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
```

**TypeScript**
```typescript
function traverse(head: ListNode | null): number[] {
    const result: number[] = [];
    while (head) {
        result.push(head.val);
        head = head.next;
    }
    return result;
}

function getLength(head: ListNode | null): number {
    let count = 0;
    while (head) { count++; head = head.next; }
    return count;
}
```

### 2. Insert at Head

**Python**
```python
def insert_at_head(head, val):
    new_node = ListNode(val)
    new_node.next = head
    return new_node  # new head
```

**C++**
```cpp
ListNode* insertAtHead(ListNode* head, int val) {
    ListNode* newHead = new ListNode(val);
    newHead->next = head;
    return newHead;
}
```

**TypeScript**
```typescript
function insertAtHead(head: ListNode | null, val: number): ListNode {
    const newNode = new ListNode(val);
    newNode.next = head;
    return newNode;
}
```

### 3. Insert at Tail

**Python**
```python
def insert_at_tail(head, val):
    new_node = ListNode(val)
    if not head:
        return new_node
    current = head
    while current.next:
        current = current.next
    current.next = new_node
    return head
```

**C++**
```cpp
ListNode* insertAtTail(ListNode* head, int val) {
    ListNode* newNode = new ListNode(val);
    if (!head) return newNode;
    ListNode* current = head;
    while (current->next) current = current->next;
    current->next = newNode;
    return head;
}
```

**TypeScript**
```typescript
function insertAtTail(head: ListNode | null, val: number): ListNode {
    const newNode = new ListNode(val);
    if (!head) return newNode;
    let current = head;
    while (current.next) current = current.next;
    current.next = newNode;
    return head;
}
```

### 4. Delete a Node (given value)

**Python**
```python
def delete_value(head, target):
    # Dummy node handles deleting the head uniformly
    dummy = ListNode(0)
    dummy.next = head
    prev, current = dummy, head
    while current:
        if current.val == target:
            prev.next = current.next
            return dummy.next
        prev, current = current, current.next
    return dummy.next
```

**C++**
```cpp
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
```

**TypeScript**
```typescript
function deleteValue(head: ListNode | null, target: number): ListNode | null {
    const dummy = new ListNode(0);
    dummy.next = head;
    let prev: ListNode = dummy;
    let current = head;
    while (current) {
        if (current.val === target) {
            prev.next = current.next;
            return dummy.next;
        }
        prev = current;
        current = current.next;
    }
    return dummy.next;
}
```

### 5. Build a List from Array

**Python**
```python
def build_from_array(arr):
    dummy = ListNode(0)
    current = dummy
    for val in arr:
        current.next = ListNode(val)
        current = current.next
    return dummy.next
```

**C++**
```cpp
ListNode* buildFromArray(const vector<int>& arr) {
    ListNode dummy(0);
    ListNode* current = &dummy;
    for (int val : arr) {
        current->next = new ListNode(val);
        current = current->next;
    }
    return dummy.next;
}
```

**TypeScript**
```typescript
function buildFromArray(arr: number[]): ListNode | null {
    const dummy = new ListNode(0);
    let current = dummy;
    for (const val of arr) {
        current.next = new ListNode(val);
        current = current.next;
    }
    return dummy.next;
}
```

### The Dummy Node Pattern (crucial)
Using a **dummy head** avoids special-casing the head node:

```
Without dummy (delete head):
   head = head.next                    ← special case

With dummy:
   dummy ──▶ head ──▶ ...
   prev = dummy; prev.next = head.next  ← uniform code for all positions
```

**When to use a dummy node:**
- Deleting nodes (especially the head)
- Building a new list (insertions in order)
- Merging lists

---

## Two Pointer Techniques

### 1. N-th Node from End (one pass)

Move `fast` N steps ahead, then move both pointers until `fast` reaches the end — `slow` lands on the target.

```mermaid
flowchart LR
    subgraph Start["Start: fast ahead by n"]
        A["slow"] --> B["1"] --> C["2"] --> D["3"] --> E["4"] --> F["5"] --> G["null"]
        H["fast"] --> E
    end
```

**Python**
```python
def remove_nth_from_end(head, n):
    dummy = ListNode(0, head)
    fast = slow = dummy
    for _ in range(n + 1):
        fast = fast.next
    while fast:
        fast = fast.next
        slow = slow.next
    slow.next = slow.next.next
    return dummy.next
```

**C++**
```cpp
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
```

**TypeScript**
```typescript
function removeNthFromEnd(head: ListNode | null, n: number): ListNode | null {
    const dummy = new ListNode(0, head);
    let fast: ListNode | null = dummy;
    let slow: ListNode | null = dummy;
    for (let i = 0; i < n + 1; i++) fast = fast!.next;
    while (fast) {
        fast = fast.next;
        slow = slow!.next;
    }
    slow!.next = slow!.next!.next;
    return dummy.next;
}
```

### 2. Middle of the List

**Python**
```python
def middle_node(head):
    slow = fast = head
    while fast and fast.next:
        slow = slow.next
        fast = fast.next.next
    return slow
```

**C++**
```cpp
ListNode* middleNode(ListNode* head) {
    ListNode* slow = head;
    ListNode* fast = head;
    while (fast && fast->next) {
        slow = slow->next;
        fast = fast->next->next;
    }
    return slow;
}
```

**TypeScript**
```typescript
function middleNode(head: ListNode | null): ListNode | null {
    let slow = head;
    let fast = head;
    while (fast && fast.next) {
        slow = slow!.next;
        fast = fast.next.next;
    }
    return slow;
}
```

### 3. Palindrome Check

**Python**
```python
def is_palindrome(head):
    # Find middle, reverse second half, compare
    slow = fast = head
    while fast and fast.next:
        slow = slow.next
        fast = fast.next.next
    # Reverse second half starting at slow
    prev = None
    while slow:
        next_node = slow.next
        slow.next = prev
        prev = slow
        slow = next_node
    # Compare halves
    left, right = head, prev
    while right:
        if left.val != right.val:
            return False
        left = left.next
        right = right.next
    return True
```

**C++**
```cpp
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
```

**TypeScript**
```typescript
function isPalindrome(head: ListNode | null): boolean {
    let slow = head;
    let fast = head;
    while (fast && fast.next) {
        slow = slow!.next;
        fast = fast.next.next;
    }
    let prev: ListNode | null = null;
    while (slow) {
        const nextNode = slow.next;
        slow.next = prev;
        prev = slow;
        slow = nextNode;
    }
    let left = head;
    let right = prev;
    while (right) {
        if (left!.val !== right.val) return false;
        left = left!.next;
        right = right.next;
    }
    return true;
}
```

---

## Fast & Slow Pointer (Floyd's Algorithm)

### The Core Idea
Two pointers move at different speeds — `slow` moves 1 step, `fast` moves 2 steps. They meet **iff** there's a cycle.

```
No cycle:  fast reaches null → no cycle
With cycle: fast and slow eventually meet inside the cycle
```

### Why it works (the math)
If there's a cycle of length `L` and the tail is length `T` before it:
- When `slow` enters the cycle, `fast` is already inside it, at most `L` steps ahead
- Each iteration closes the gap by 1 → they meet in at most `L` steps
- **Meeting point** is exactly `T` steps from the cycle start (used for cycle detection)

### Finding the Cycle Start
```
Distance from head to cycle start = distance from meeting point to cycle start
```

```mermaid
flowchart LR
    H["head"] --> A["a"] --> B["b"] --> C["c (cycle start)"]
    C --> D["d"] --> E["e"] --> M["meeting point"] --> C
```

**Python**
```python
def has_cycle(head):
    slow = fast = head
    while fast and fast.next:
        slow = slow.next
        fast = fast.next.next
        if slow == fast:
            return True
    return False

def detect_cycle_start(head):
    slow = fast = head
    while fast and fast.next:
        slow = slow.next
        fast = fast.next.next
        if slow == fast:
            # Move slow back to head; advance both at same speed
            slow = head
            while slow != fast:
                slow = slow.next
                fast = fast.next
            return slow
    return None
```

**C++**
```cpp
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
```

**TypeScript**
```typescript
function hasCycle(head: ListNode | null): boolean {
    let slow = head;
    let fast = head;
    while (fast && fast.next) {
        slow = slow!.next;
        fast = fast.next.next;
        if (slow === fast) return true;
    }
    return false;
}

function detectCycleStart(head: ListNode | null): ListNode | null {
    let slow = head;
    let fast = head;
    while (fast && fast.next) {
        slow = slow!.next;
        fast = fast.next.next;
        if (slow === fast) {
            slow = head;
            while (slow !== fast) {
                slow = slow!.next;
                fast = fast!.next;
            }
            return slow;
        }
    }
    return null;
}
```

### Variants
| Problem | Twist | Approach |
|---------|-------|----------|
| Cycle detection | Does a cycle exist? | fast/slow meet |
| Cycle start | Where does the cycle begin? | reset slow to head, advance both 1 step |
| Cycle length | How long is the cycle? | keep fast still, count steps to return |
| Happy number | Detect cycle in digits | Floyd's on the digit-sum sequence |
| Find duplicate number | Cycle in index-array | Floyd's on `nums[nums[i]]` as pointers |

---

## Reversing a Linked List

### 1. Iterative Reverse

```
Before: 1 ──▶ 2 ──▶ 3 ──▶ null
After:  null ◀── 1 ◀── 2 ◀── 3

Step by step:
  prev = null, current = head
  each step: save next → point current.next = prev → move prev, current
```

**Python**
```python
def reverse_list(head):
    prev = None
    current = head
    while current:
        next_node = current.next
        current.next = prev
        prev = current
        current = next_node
    return prev
```

**C++**
```cpp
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
```

**TypeScript**
```typescript
function reverseList(head: ListNode | null): ListNode | null {
    let prev: ListNode | null = null;
    let current = head;
    while (current) {
        const nextNode = current.next;
        current.next = prev;
        prev = current;
        current = nextNode;
    }
    return prev;
}
```

### 2. Recursive Reverse

**Python**
```python
def reverse_list_recursive(head):
    if not head or not head.next:
        return head
    new_head = reverse_list_recursive(head.next)
    head.next.next = head
    head.next = None
    return new_head
```

**C++**
```cpp
ListNode* reverseListRecursive(ListNode* head) {
    if (!head || !head->next) return head;
    ListNode* newHead = reverseListRecursive(head->next);
    head->next->next = head;
    head->next = nullptr;
    return newHead;
}
```

**TypeScript**
```typescript
function reverseListRecursive(head: ListNode | null): ListNode | null {
    if (!head || !head.next) return head;
    const newHead = reverseListRecursive(head.next);
    head.next.next = head;
    head.next = null;
    return newHead;
}
```

### 3. Reverse a Sublist (positions left..right)

**Python**
```python
def reverse_between(head, left, right):
    dummy = ListNode(0, head)
    prev = dummy
    for _ in range(left - 1):
        prev = prev.next
    current = prev.next
    # Repeatedly move current.next to front of the sublist
    for _ in range(right - left):
        next_node = current.next
        current.next = next_node.next
        next_node.next = prev.next
        prev.next = next_node
    return dummy.next
```

**C++**
```cpp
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
```

**TypeScript**
```typescript
function reverseBetween(head: ListNode | null, left: number, right: number): ListNode | null {
    const dummy = new ListNode(0, head);
    let prev: ListNode = dummy;
    for (let i = 0; i < left - 1; i++) prev = prev.next!;
    let current = prev.next;
    for (let i = 0; i < right - left; i++) {
        const nextNode = current!.next;
        current!.next = nextNode!.next;
        nextNode!.next = prev.next;
        prev.next = nextNode;
    }
    return dummy.next;
}
```

### Reverse K-Group (hard variant)
Reverse nodes in groups of size `k`, left-to-right, leaving the tail group as-is if shorter than `k`.

**Python**
```python
def reverse_k_group(head, k):
    dummy = ListNode(0, head)
    group_prev = dummy
    while True:
        kth = group_prev
        for _ in range(k):
            kth = kth.next
            if not kth:
                return dummy.next
        group_next = kth.next
        first = group_prev.next  # becomes the tail of the reversed group
        prev, current = kth.next, first
        while current != group_next:
            next_node = current.next
            current.next = prev
            prev = current
            current = next_node
        group_prev.next = prev
        group_prev = first
```

**C++**
```cpp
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
```

**TypeScript**
```typescript
function reverseKGroup(head: ListNode | null, k: number): ListNode | null {
    const dummy = new ListNode(0, head);
    let groupPrev: ListNode = dummy;
    while (true) {
        let kth: ListNode | null = groupPrev;
        for (let i = 0; i < k; i++) {
            kth = kth!.next;
            if (!kth) return dummy.next;
        }
        const groupNext = kth.next;
        const first = groupPrev.next;  // becomes the tail of the reversed group
        let prev: ListNode | null = kth.next;
        let current = first;
        while (current !== groupNext) {
            const nextNode = current!.next;
            current!.next = prev;
            prev = current;
            current = nextNode;
        }
        groupPrev.next = prev;
        groupPrev = first!;
    }
}
```

---

## Cycle Detection

### Floyd's vs Hash Set
| Approach | Time | Space | Notes |
|----------|------|-------|-------|
| **Hash set** (visited nodes) | O(n) | O(n) | Simple; uses extra memory |
| **Floyd's (fast/slow)** | O(n) | O(1) | The interview answer — constant space |

**Python (hash set alternative)**
```python
def has_cycle_hash(head):
    seen = set()
    while head:
        if head in seen:
            return True
        seen.add(head)
        head = head.next
    return False
```

**C++**
```cpp
#include <unordered_set>

bool hasCycleHash(ListNode* head) {
    unordered_set<ListNode*> seen;
    while (head) {
        if (seen.count(head)) return true;
        seen.insert(head);
        head = head->next;
    }
    return false;
}
```

**TypeScript**
```typescript
function hasCycleHash(head: ListNode | null): boolean {
    const seen = new Set<ListNode>();
    while (head) {
        if (seen.has(head)) return true;
        seen.add(head);
        head = head.next;
    }
    return false;
}
```

**Interview answer:** *"I'd use Floyd's cycle detection — O(1) space. The hash set works but the whole point of the problem is the constant-space two-pointer trick."*

---

## Merge Operations

### 1. Merge Two Sorted Lists

**Python**
```python
def merge_two_lists(l1, l2):
    dummy = ListNode(0)
    current = dummy
    while l1 and l2:
        if l1.val <= l2.val:
            current.next = l1
            l1 = l1.next
        else:
            current.next = l2
            l2 = l2.next
        current = current.next
    current.next = l1 if l1 else l2
    return dummy.next
```

**C++**
```cpp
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
```

**TypeScript**
```typescript
function mergeTwoLists(l1: ListNode | null, l2: ListNode | null): ListNode | null {
    const dummy = new ListNode(0);
    let current = dummy;
    while (l1 && l2) {
        if (l1.val <= l2.val) {
            current.next = l1;
            l1 = l1.next;
        } else {
            current.next = l2;
            l2 = l2.next;
        }
        current = current.next;
    }
    current.next = l1 ?? l2;
    return dummy.next;
}
```

### 2. Merge K Sorted Lists (divide & conquer)

**Python**
```python
def merge_k_lists(lists):
    def merge(l1, l2):
        dummy = ListNode(0)
        current = dummy
        while l1 and l2:
            if l1.val <= l2.val:
                current.next = l1
                l1 = l1.next
            else:
                current.next = l2
                l2 = l2.next
            current = current.next
        current.next = l1 if l1 else l2
        return dummy.next

    if not lists:
        return None
    step = 1
    while step < len(lists):
        for i in range(0, len(lists) - step, step * 2):
            lists[i] = merge(lists[i], lists[i + step])
        step *= 2
    return lists[0]
```

**C++**
```cpp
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
```

**TypeScript**
```typescript
function mergeKLists(lists: (ListNode | null)[]): ListNode | null {
    if (lists.length === 0) return null;
    let step = 1;
    while (step < lists.length) {
        for (let i = 0; i + step < lists.length; i += step * 2) {
            lists[i] = mergeTwoLists(lists[i], lists[i + step]);
        }
        step *= 2;
    }
    return lists[0];
}
```

**Complexity:** O(N log k) time (N = total nodes, k = number of lists), O(1) extra space (beyond recursion/merge).

### 3. Sort a Linked List (Merge Sort)

**Python**
```python
def sort_list(head):
    if not head or not head.next:
        return head
    # Split at middle
    slow, fast = head, head.next
    while fast and fast.next:
        slow = slow.next
        fast = fast.next.next
    right = sort_list(slow.next)
    slow.next = None
    left = sort_list(head)
    return merge_two_lists(left, right)
```

**C++**
```cpp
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
```

**TypeScript**
```typescript
function sortList(head: ListNode | null): ListNode | null {
    if (!head || !head.next) return head;
    let slow = head;
    let fast = head.next;
    while (fast && fast.next) {
        slow = slow.next!;
        fast = fast.next.next;
    }
    const right = sortList(slow.next);
    slow.next = null;
    const left = sortList(head);
    return mergeTwoLists(left, right);
}
```

**Why merge sort (not quicksort) for linked lists?** No random access → quicksort's partitioning needs index access; merge sort only needs sequential traversal. O(n log n) guaranteed.

---

## Common Patterns & Problems

### Pattern 1: Find Intersection of Two Lists

**Approach:** align the lists by length — advance the longer list's pointer so both traverse the same remaining distance.

**Python**
```python
def get_intersection_node(head_a, head_b):
    len_a, len_b = 0, 0
    a, b = head_a, head_b
    while a:
        len_a += 1
        a = a.next
    while b:
        len_b += 1
        b = b.next
    a, b = head_a, head_b
    for _ in range(abs(len_a - len_b)):
        if len_a > len_b:
            a = a.next
        else:
            b = b.next
    while a and b:
        if a == b:
            return a
        a = a.next
        b = b.next
    return None
```

**C++**
```cpp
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
```

**TypeScript**
```typescript
function getIntersectionNode(headA: ListNode | null, headB: ListNode | null): ListNode | null {
    let lenA = 0, lenB = 0;
    for (let a = headA; a; a = a.next) lenA++;
    for (let b = headB; b; b = b.next) lenB++;
    let a = headA, b = headB;
    for (let i = 0; i < Math.abs(lenA - lenB); i++) {
        if (lenA > lenB) a = a!.next;
        else b = b!.next;
    }
    while (a && b) {
        if (a === b) return a;
        a = a.next;
        b = b.next;
    }
    return null;
}
```

**Elegant two-pointer trick (no length computation):** walk each list, and when a pointer reaches the end, redirect it to the *other* list's head. They meet at the intersection (or both reach null).

**Python**
```python
def get_intersection_node_trick(head_a, head_b):
    a, b = head_a, head_b
    while a != b:
        a = a.next if a else head_b
        b = b.next if b else head_a
    return a
```

**C++**
```cpp
ListNode* getIntersectionNodeTrick(ListNode* headA, ListNode* headB) {
    ListNode* a = headA;
    ListNode* b = headB;
    while (a != b) {
        a = a ? a->next : headB;
        b = b ? b->next : headA;
    }
    return a;
}
```

**TypeScript**
```typescript
function getIntersectionNodeTrick(headA: ListNode | null, headB: ListNode | null): ListNode | null {
    let a = headA, b = headB;
    while (a !== b) {
        a = a ? a.next : headB;
        b = b ? b.next : headA;
    }
    return a;
}
```

### Pattern 2: Remove Duplicates from Sorted List

**Python**
```python
def delete_duplicates(head):
    current = head
    while current and current.next:
        if current.val == current.next.val:
            current.next = current.next.next
        else:
            current = current.next
    return head
```

**C++**
```cpp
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
```

**TypeScript**
```typescript
function deleteDuplicates(head: ListNode | null): ListNode | null {
    let current = head;
    while (current && current.next) {
        if (current.val === current.next.val) {
            current.next = current.next.next;
        } else {
            current = current.next;
        }
    }
    return head;
}
```

### Pattern 3: Add Two Numbers (digits stored in reverse)

```
  2 ─▶ 4 ─▶ 3   (342)
+ 5 ─▶ 6 ─▶ 4   (465)
= 7 ─▶ 0 ─▶ 8   (807)
```

**Python**
```python
def add_two_numbers(l1, l2):
    dummy = ListNode(0)
    current = dummy
    carry = 0
    while l1 or l2 or carry:
        sum_val = carry
        if l1:
            sum_val += l1.val
            l1 = l1.next
        if l2:
            sum_val += l2.val
            l2 = l2.next
        carry = sum_val // 10
        current.next = ListNode(sum_val % 10)
        current = current.next
    return dummy.next
```

**C++**
```cpp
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
```

**TypeScript**
```typescript
function addTwoNumbers(l1: ListNode | null, l2: ListNode | null): ListNode | null {
    const dummy = new ListNode(0);
    let current = dummy;
    let carry = 0;
    while (l1 || l2 || carry) {
        let sum = carry;
        if (l1) { sum += l1.val; l1 = l1.next; }
        if (l2) { sum += l2.val; l2 = l2.next; }
        carry = Math.floor(sum / 10);
        current.next = new ListNode(sum % 10);
        current = current.next;
    }
    return dummy.next;
}
```

### Pattern 4: LRU Cache (Doubly Linked List + Hash Map)

The classic use of a **doubly linked list**: `get` and `put` both O(1) using a hash map (key → node) + a doubly linked list maintaining access order.

```
HashMap: key ──▶ node
Doubly linked list: MRU ⇄ ... ⇄ LRU (head = most recently used)

get(key):  node = map[key]; move node to head
put(key):  if exists, update + move to head
           else add at head; if over capacity, evict LRU (tail)
```

**Python**
```python
class LRUCache:
    def __init__(self, capacity):
        self.capacity = capacity
        self.cache = {}
        self.head = DoublyListNode(0)  # MRU
        self.tail = DoublyListNode(0)  # LRU
        self.head.next = self.tail
        self.tail.prev = self.head

    def _remove(self, node):
        node.prev.next = node.next
        node.next.prev = node.prev

    def _add_to_head(self, node):
        node.next = self.head.next
        node.prev = self.head
        self.head.next.prev = node
        self.head.next = node

    def get(self, key):
        if key not in self.cache:
            return -1
        node = self.cache[key]
        self._remove(node)
        self._add_to_head(node)
        return node.val

    def put(self, key, value):
        if key in self.cache:
            node = self.cache[key]
            node.val = value
            self._remove(node)
            self._add_to_head(node)
        else:
            node = DoublyListNode(value)
            node.key = key
            self.cache[key] = node
            self._add_to_head(node)
            if len(self.cache) > self.capacity:
                lru = self.tail.prev
                self._remove(lru)
                del self.cache[lru.key]
```

**C++**
```cpp
#include <unordered_map>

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
```

**TypeScript**
```typescript
class LRUCache {
    private capacity: number;
    private cache = new Map<number, DoublyListNode>();
    private head: DoublyListNode;
    private tail: DoublyListNode;

    constructor(capacity: number) {
        this.capacity = capacity;
        this.head = new DoublyListNode(0);
        this.tail = new DoublyListNode(0);
        this.head.next = this.tail;
        this.tail.prev = this.head;
    }

    private remove(node: DoublyListNode): void {
        node.prev!.next = node.next;
        node.next!.prev = node.prev;
    }

    private addToHead(node: DoublyListNode): void {
        node.next = this.head.next;
        node.prev = this.head;
        this.head.next!.prev = node;
        this.head.next = node;
    }

    get(key: number): number {
        if (!this.cache.has(key)) return -1;
        const node = this.cache.get(key)!;
        this.remove(node);
        this.addToHead(node);
        return node.val;
    }

    put(key: number, value: number): void {
        if (this.cache.has(key)) {
            const node = this.cache.get(key)!;
            node.val = value;
            this.remove(node);
            this.addToHead(node);
        } else {
            const node = new DoublyListNode(value);
            (node as any).key = key;
            this.cache.set(key, node);
            this.addToHead(node);
            if (this.cache.size > this.capacity) {
                const lru = this.tail.prev!;
                this.remove(lru);
                this.cache.delete((lru as any).key);
            }
        }
    }
}
```

### Pattern 5: Rotate List

**Python**
```python
def rotate_right(head, k):
    if not head or not head.next:
        return head
    # Get length and connect tail to head
    length = 1
    tail = head
    while tail.next:
        tail = tail.next
        length += 1
    tail.next = head
    # New head is at (length - k % length)
    k = k % length
    for _ in range(length - k):
        tail = tail.next
    new_head = tail.next
    tail.next = None
    return new_head
```

**C++**
```cpp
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
```

**TypeScript**
```typescript
function rotateRight(head: ListNode | null, k: number): ListNode | null {
    if (!head || !head.next) return head;
    let length = 1;
    let tail = head;
    while (tail.next) {
        tail = tail.next;
        length++;
    }
    tail.next = head;
    k = k % length;
    for (let i = 0; i < length - k; i++) tail = tail.next!;
    const newHead = tail.next;
    tail.next = null;
    return newHead;
}
```

---

## Time & Space Complexity

| Operation | Singly Linked List | Notes |
|-----------|-------------------|-------|
| Access (by index) | O(n) | Must traverse |
| Search | O(n) | Must traverse |
| Insert at head | O(1) | The linked list superpower |
| Insert at tail | O(n) | O(1) with tail pointer |
| Insert at position | O(n) | Find position, then O(1) |
| Delete at head | O(1) | |
| Delete at tail | O(n) | O(1) with tail pointer + prev |
| Delete given node only | O(1)* | *only if node is not tail (swap with next) |

| Algorithm | Time | Space |
|-----------|------|-------|
| Traverse / length | O(n) | O(1) |
| Reverse (iterative) | O(n) | O(1) |
| Reverse (recursive) | O(n) | O(n) stack |
| Middle node (fast/slow) | O(n) | O(1) |
| Cycle detection (Floyd's) | O(n) | O(1) |
| Remove nth from end | O(n) | O(1) |
| Merge two sorted | O(n + m) | O(1) |
| Merge k sorted | O(N log k) | O(1) |
| Sort (merge sort) | O(n log n) | O(log n) stack |
| Palindrome | O(n) | O(1) |
| LRU cache get/put | O(1) | O(capacity) |

---

## Quick Reference

### When to use what technique?
- **Fast & slow pointer**: cycle detection, middle node, palindrome, find nth from end
- **Dummy node**: deletions, building lists, merging — avoids head special-cases
- **Two pointers**: intersection, sorted merge, removing duplicates
- **Reverse**: palindrome, reorder list, k-group problems
- **Recursion**: reversal, merge sort, problems with "process from the end" logic
- **Doubly linked list + hash map**: LRU cache, O(1) get/put

### Common Mistakes
1. **Not checking `head` for null** → null pointer dereference
2. **Losing the next pointer** when rewiring → always save `next` before changing `current.next`
3. **Forgetting the dummy node** on head deletions → special-case bugs
4. **Infinite loop in fast/slow** → the loop condition must be `while fast and fast.next`
5. **Not handling cycles** in traversal → visited set or fast/slow
6. **Off-by-one in "nth from end"** → move fast `n+1` steps with a dummy (so slow lands *before* the target, enabling deletion)

### Problems by Difficulty

**Easy**: Reverse Linked List, Middle of the Linked List, Merge Two Sorted Lists, Remove Duplicates from Sorted List, Linked List Cycle, Delete Node in a Linked List

**Medium**: Add Two Numbers, Remove Nth Node From End of List, Reorder List, Odd Even Linked List, Sort List, Intersection of Two Linked Lists, LRU Cache, Rotate List, Swap Nodes in Pairs

**Hard**: Reverse Nodes in K-Group, Merge K Sorted Lists, Copy List with Random Pointer, LFU Cache, Find the Duplicate Number

---

## Implementations

Full implementations available in:
- **Python**: `linked_lists/linked_lists.py`
- **C++**: `linked_lists/linked_lists.cpp`
- **TypeScript**: `linked_lists/linked_lists.ts`

### Running Python
```bash
python3 linked_lists/linked_lists.py
```

### Running C++
```bash
g++ -std=c++17 -o linked_lists linked_lists/linked_lists.cpp
./linked_lists
```
Note: The C++ file includes all necessary headers (`<iostream>`, `<vector>`, `<memory>`, `<unordered_map>`, `<cstdlib>`).

### Running TypeScript
```bash
npx ts-node linked_lists/linked_lists.ts
# Or compile first:
tsc linked_lists/linked_lists.ts
node linked_lists/linked_lists.js
```

---

*Last Updated: August 2026*
