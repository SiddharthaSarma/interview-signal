// Linked Lists — complete interview implementation (TypeScript).
//
// Run:      npx ts-node linked_lists/linked_lists.ts
// Or:       tsc linked_lists/linked_lists.ts && node linked_lists/linked_lists.js

declare const process: { exit(code?: number): void };

class ListNode {
    val: number;
    next: ListNode | null;
    constructor(val: number, next: ListNode | null = null) {
        this.val = val;
        this.next = next;
    }
}

class DoublyListNode {
    val: number;
    key: number;
    prev: DoublyListNode | null;
    next: DoublyListNode | null;
    constructor(val: number, prev: DoublyListNode | null = null, next: DoublyListNode | null = null) {
        this.val = val;
        this.key = 0;
        this.prev = prev;
        this.next = next;
    }
}

// ---------------------------------------------------------------------------
// Build & basic operations
// ---------------------------------------------------------------------------

function buildFromArray(arr: number[]): ListNode | null {
    const dummy = new ListNode(0);
    let current = dummy;
    for (const val of arr) {
        current.next = new ListNode(val);
        current = current.next;
    }
    return dummy.next;
}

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

function insertAtHead(head: ListNode | null, val: number): ListNode {
    const newNode = new ListNode(val);
    newNode.next = head;
    return newNode;
}

function insertAtTail(head: ListNode | null, val: number): ListNode {
    const newNode = new ListNode(val);
    if (!head) return newNode;
    let current = head;
    while (current.next) current = current.next;
    current.next = newNode;
    return head;
}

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

// ---------------------------------------------------------------------------
// Two pointer techniques
// ---------------------------------------------------------------------------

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

function middleNode(head: ListNode | null): ListNode | null {
    let slow = head;
    let fast = head;
    while (fast && fast.next) {
        slow = slow!.next;
        fast = fast.next.next;
    }
    return slow;
}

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

// ---------------------------------------------------------------------------
// Fast & slow pointer (Floyd's algorithm)
// ---------------------------------------------------------------------------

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

function hasCycleHash(head: ListNode | null): boolean {
    const seen = new Set<ListNode>();
    while (head) {
        if (seen.has(head)) return true;
        seen.add(head);
        head = head.next;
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

// ---------------------------------------------------------------------------
// Reversing
// ---------------------------------------------------------------------------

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

function reverseListRecursive(head: ListNode | null): ListNode | null {
    if (!head || !head.next) return head;
    const newHead = reverseListRecursive(head.next);
    head.next.next = head;
    head.next = null;
    return newHead;
}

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

// ---------------------------------------------------------------------------
// Merge operations
// ---------------------------------------------------------------------------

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

function sortList(head: ListNode | null): ListNode | null {
    if (!head || !head.next) return head;
    let slow: ListNode | null = head;
    let fast: ListNode | null = head.next;
    while (fast && fast.next) {
        slow = slow!.next;
        fast = fast.next.next;
    }
    const right = sortList(slow!.next);
    slow!.next = null;
    const left = sortList(head);
    return mergeTwoLists(left, right);
}

// ---------------------------------------------------------------------------
// Common patterns
// ---------------------------------------------------------------------------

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

function getIntersectionNodeTrick(headA: ListNode | null, headB: ListNode | null): ListNode | null {
    let a = headA, b = headB;
    while (a !== b) {
        a = a ? a.next : headB;
        b = b ? b.next : headA;
    }
    return a;
}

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

// ---------------------------------------------------------------------------
// LRU cache
// ---------------------------------------------------------------------------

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
            node.key = key;
            this.cache.set(key, node);
            this.addToHead(node);
            if (this.cache.size > this.capacity) {
                const lru = this.tail.prev!;
                this.remove(lru);
                this.cache.delete(lru.key);
            }
        }
    }
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

let allPass = true;

function expect(actual: number[], expected: number[], name: string): void {
    const ok = JSON.stringify(actual) === JSON.stringify(expected);
    if (!ok) allPass = false;
    console.log(`  [${ok ? 'PASS' : 'FAIL'}] ${name}: got [${actual}], expected [${expected}]`);
}

function expectInt(actual: number, expected: number, name: string): void {
    const ok = actual === expected;
    if (!ok) allPass = false;
    console.log(`  [${ok ? 'PASS' : 'FAIL'}] ${name}: got ${actual}, expected ${expected}`);
}

function expectBool(actual: boolean, expected: boolean, name: string): void {
    const ok = actual === expected;
    if (!ok) allPass = false;
    console.log(`  [${ok ? 'PASS' : 'FAIL'}] ${name}: got ${actual}, expected ${expected}`);
}

function expectNull(actual: ListNode | null, name: string): void {
    const ok = actual === null;
    if (!ok) allPass = false;
    console.log(`  [${ok ? 'PASS' : 'FAIL'}] ${name}: got ${actual ? actual.val : 'null'}, expected null`);
}

console.log('== build / traverse ==');
let head = buildFromArray([1, 2, 3, 4, 5]);
expect(traverse(head), [1, 2, 3, 4, 5], 'build + traverse');
expectInt(getLength(head), 5, 'length');

console.log('== insert / delete ==');
head = insertAtHead(head, 0);
expect(traverse(head), [0, 1, 2, 3, 4, 5], 'insert at head');
head = insertAtTail(head, 6);
expect(traverse(head), [0, 1, 2, 3, 4, 5, 6], 'insert at tail');
head = deleteValue(head, 0);
expect(traverse(head), [1, 2, 3, 4, 5, 6], 'delete head');
head = deleteValue(head, 4);
expect(traverse(head), [1, 2, 3, 5, 6], 'delete middle');

console.log('== two pointers ==');
head = buildFromArray([1, 2, 3, 4, 5]);
expectInt(middleNode(head)!.val, 3, 'middle node (odd)');
const headEven = buildFromArray([1, 2, 3, 4]);
expectInt(middleNode(headEven)!.val, 3, 'middle node (even)');
head = buildFromArray([1, 2, 3, 4, 5]);
head = removeNthFromEnd(head, 2);
expect(traverse(head), [1, 2, 3, 5], 'remove 2nd from end');
expectBool(isPalindrome(buildFromArray([1, 2, 3, 2, 1])), true, 'palindrome true');
expectBool(isPalindrome(buildFromArray([1, 2, 3])), false, 'palindrome false');

console.log('== cycles ==');
let a = buildFromArray([1, 2, 3, 4, 5]);
expectBool(hasCycle(a), false, 'no cycle');
expectBool(hasCycleHash(a), false, 'no cycle (hash)');
a!.next!.next!.next!.next!.next = a!.next!.next!;  // 5 -> 3, cycle start = 3
expectBool(hasCycle(a), true, 'cycle exists');
expectInt(detectCycleStart(a)!.val, 3, 'cycle start');

console.log('== reversing ==');
head = buildFromArray([1, 2, 3, 4, 5]);
expect(traverse(reverseList(head)), [5, 4, 3, 2, 1], 'reverse iterative');
head = buildFromArray([1, 2, 3, 4, 5]);
expect(traverse(reverseListRecursive(head)), [5, 4, 3, 2, 1], 'reverse recursive');
head = buildFromArray([1, 2, 3, 4, 5]);
expect(traverse(reverseBetween(head, 2, 4)), [1, 4, 3, 2, 5], 'reverse between');
head = buildFromArray([1, 2, 3, 4, 5]);
expect(traverse(reverseKGroup(head, 2)), [2, 1, 4, 3, 5], 'reverse k group');

console.log('== merging ==');
let l1 = buildFromArray([1, 3, 5]);
let l2 = buildFromArray([2, 4, 6]);
expect(traverse(mergeTwoLists(l1, l2)), [1, 2, 3, 4, 5, 6], 'merge two');
let lists: (ListNode | null)[] = [buildFromArray([1, 4, 5]), buildFromArray([1, 3, 4]), buildFromArray([2, 6])];
expect(traverse(mergeKLists(lists)), [1, 1, 2, 3, 4, 4, 5, 6], 'merge k');
head = buildFromArray([4, 2, 1, 3]);
expect(traverse(sortList(head)), [1, 2, 3, 4], 'sort list');

console.log('== intersection ==');
const common = buildFromArray([8, 9, 10]);
let listA = buildFromArray([1, 2, 3]);
let listB = buildFromArray([4, 5]);
let tailA = listA;
let tailB = listB;
while (tailA!.next) tailA = tailA!.next;
while (tailB!.next) tailB = tailB!.next;
tailA!.next = common;
tailB!.next = common;
expectInt(getIntersectionNode(listA, listB)!.val, 8, 'intersection');
listA = buildFromArray([1, 2, 3]);
listB = buildFromArray([4, 5]);
tailA = listA;
tailB = listB;
while (tailA!.next) tailA = tailA!.next;
while (tailB!.next) tailB = tailB!.next;
tailA!.next = common;
tailB!.next = common;
expectInt(getIntersectionNodeTrick(listA, listB)!.val, 8, 'intersection trick');
expectNull(getIntersectionNode(buildFromArray([1]), buildFromArray([2])), 'no intersection');

console.log('== duplicates / add / rotate ==');
expect(traverse(deleteDuplicates(buildFromArray([1, 1, 2, 3, 3]))), [1, 2, 3], 'delete duplicates');
l1 = buildFromArray([2, 4, 3]);
l2 = buildFromArray([5, 6, 4]);
expect(traverse(addTwoNumbers(l1, l2)), [7, 0, 8], 'add two numbers');
expect(traverse(rotateRight(buildFromArray([1, 2, 3, 4, 5]), 2)), [4, 5, 1, 2, 3], 'rotate right');

console.log('== LRU cache ==');
const cache = new LRUCache(2);
cache.put(1, 1);
cache.put(2, 2);
expectInt(cache.get(1), 1, 'lru get 1');
cache.put(3, 3);  // evicts 2
expectInt(cache.get(2), -1, 'lru evicted 2');
cache.put(4, 4);  // evicts 1
expectInt(cache.get(1), -1, 'lru evicted 1');
expectInt(cache.get(3), 3, 'lru get 3');
expectInt(cache.get(4), 4, 'lru get 4');

console.log('');
console.log(allPass ? 'ALL TESTS PASSED' : 'SOME TESTS FAILED');
process.exit(allPass ? 0 : 1);
