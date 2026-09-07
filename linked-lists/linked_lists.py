"""Linked Lists — complete interview implementation (Python).

Run:  python3 linked_lists/linked_lists.py
"""


class ListNode:
    def __init__(self, val=0, next=None):
        self.val = val
        self.next = next


class DoublyListNode:
    def __init__(self, val=0, prev=None, next=None):
        self.val = val
        self.prev = prev
        self.next = next


# ---------------------------------------------------------------------------
# Build & basic operations
# ---------------------------------------------------------------------------

def build_from_array(arr):
    dummy = ListNode(0)
    current = dummy
    for val in arr:
        current.next = ListNode(val)
        current = current.next
    return dummy.next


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


def insert_at_head(head, val):
    new_node = ListNode(val)
    new_node.next = head
    return new_node


def insert_at_tail(head, val):
    new_node = ListNode(val)
    if not head:
        return new_node
    current = head
    while current.next:
        current = current.next
    current.next = new_node
    return head


def delete_value(head, target):
    dummy = ListNode(0)
    dummy.next = head
    prev, current = dummy, head
    while current:
        if current.val == target:
            prev.next = current.next
            return dummy.next
        prev, current = current, current.next
    return dummy.next


# ---------------------------------------------------------------------------
# Two pointer techniques
# ---------------------------------------------------------------------------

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


def middle_node(head):
    slow = fast = head
    while fast and fast.next:
        slow = slow.next
        fast = fast.next.next
    return slow


def is_palindrome(head):
    slow = fast = head
    while fast and fast.next:
        slow = slow.next
        fast = fast.next.next
    prev = None
    while slow:
        next_node = slow.next
        slow.next = prev
        prev = slow
        slow = next_node
    left, right = head, prev
    while right:
        if left.val != right.val:
            return False
        left = left.next
        right = right.next
    return True


# ---------------------------------------------------------------------------
# Fast & slow pointer (Floyd's algorithm)
# ---------------------------------------------------------------------------

def has_cycle(head):
    slow = fast = head
    while fast and fast.next:
        slow = slow.next
        fast = fast.next.next
        if slow == fast:
            return True
    return False


def has_cycle_hash(head):
    seen = set()
    while head:
        if head in seen:
            return True
        seen.add(head)
        head = head.next
    return False


def detect_cycle_start(head):
    slow = fast = head
    while fast and fast.next:
        slow = slow.next
        fast = fast.next.next
        if slow == fast:
            slow = head
            while slow != fast:
                slow = slow.next
                fast = fast.next
            return slow
    return None


# ---------------------------------------------------------------------------
# Reversing
# ---------------------------------------------------------------------------

def reverse_list(head):
    prev = None
    current = head
    while current:
        next_node = current.next
        current.next = prev
        prev = current
        current = next_node
    return prev


def reverse_list_recursive(head):
    if not head or not head.next:
        return head
    new_head = reverse_list_recursive(head.next)
    head.next.next = head
    head.next = None
    return new_head


def reverse_between(head, left, right):
    dummy = ListNode(0, head)
    prev = dummy
    for _ in range(left - 1):
        prev = prev.next
    current = prev.next
    for _ in range(right - left):
        next_node = current.next
        current.next = next_node.next
        next_node.next = prev.next
        prev.next = next_node
    return dummy.next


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


# ---------------------------------------------------------------------------
# Merge operations
# ---------------------------------------------------------------------------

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


def merge_k_lists(lists):
    if not lists:
        return None
    step = 1
    while step < len(lists):
        for i in range(0, len(lists) - step, step * 2):
            lists[i] = merge_two_lists(lists[i], lists[i + step])
        step *= 2
    return lists[0]


def sort_list(head):
    if not head or not head.next:
        return head
    slow, fast = head, head.next
    while fast and fast.next:
        slow = slow.next
        fast = fast.next.next
    right = sort_list(slow.next)
    slow.next = None
    left = sort_list(head)
    return merge_two_lists(left, right)


# ---------------------------------------------------------------------------
# Common patterns
# ---------------------------------------------------------------------------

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


def get_intersection_node_trick(head_a, head_b):
    a, b = head_a, head_b
    while a != b:
        a = a.next if a else head_b
        b = b.next if b else head_a
    return a


def delete_duplicates(head):
    current = head
    while current and current.next:
        if current.val == current.next.val:
            current.next = current.next.next
        else:
            current = current.next
    return head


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


def rotate_right(head, k):
    if not head or not head.next:
        return head
    length = 1
    tail = head
    while tail.next:
        tail = tail.next
        length += 1
    tail.next = head
    k = k % length
    for _ in range(length - k):
        tail = tail.next
    new_head = tail.next
    tail.next = None
    return new_head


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


# ---------------------------------------------------------------------------
# Tests
# ---------------------------------------------------------------------------

def expect(actual, expected, name):
    status = "PASS" if actual == expected else "FAIL"
    print(f"  [{status}] {name}: got {actual}, expected {expected}")
    return actual == expected


def main():
    all_pass = True

    print("== build / traverse ==")
    head = build_from_array([1, 2, 3, 4, 5])
    all_pass &= expect(traverse(head), [1, 2, 3, 4, 5], "build + traverse")
    all_pass &= expect(get_length(head), 5, "length")

    print("== insert / delete ==")
    head = insert_at_head(head, 0)
    all_pass &= expect(traverse(head), [0, 1, 2, 3, 4, 5], "insert at head")
    head = insert_at_tail(head, 6)
    all_pass &= expect(traverse(head), [0, 1, 2, 3, 4, 5, 6], "insert at tail")
    head = delete_value(head, 0)
    all_pass &= expect(traverse(head), [1, 2, 3, 4, 5, 6], "delete head")
    head = delete_value(head, 4)
    all_pass &= expect(traverse(head), [1, 2, 3, 5, 6], "delete middle")

    print("== two pointers ==")
    head = build_from_array([1, 2, 3, 4, 5])
    all_pass &= expect(middle_node(head).val, 3, "middle node (odd)")
    head_even = build_from_array([1, 2, 3, 4])
    all_pass &= expect(middle_node(head_even).val, 3, "middle node (even)")
    head = build_from_array([1, 2, 3, 4, 5])
    head = remove_nth_from_end(head, 2)
    all_pass &= expect(traverse(head), [1, 2, 3, 5], "remove 2nd from end")
    all_pass &= expect(is_palindrome(build_from_array([1, 2, 3, 2, 1])), True, "palindrome true")
    all_pass &= expect(is_palindrome(build_from_array([1, 2, 3])), False, "palindrome false")

    print("== cycles ==")
    a = build_from_array([1, 2, 3, 4, 5])
    all_pass &= expect(has_cycle(a), False, "no cycle")
    all_pass &= expect(has_cycle_hash(a), False, "no cycle (hash)")
    a.next.next.next.next.next = a.next.next  # 5 -> 3, cycle start = 3
    all_pass &= expect(has_cycle(a), True, "cycle exists")
    all_pass &= expect(detect_cycle_start(a).val, 3, "cycle start")

    print("== reversing ==")
    head = build_from_array([1, 2, 3, 4, 5])
    all_pass &= expect(traverse(reverse_list(head)), [5, 4, 3, 2, 1], "reverse iterative")
    head = build_from_array([1, 2, 3, 4, 5])
    all_pass &= expect(traverse(reverse_list_recursive(head)), [5, 4, 3, 2, 1], "reverse recursive")
    head = build_from_array([1, 2, 3, 4, 5])
    all_pass &= expect(traverse(reverse_between(head, 2, 4)), [1, 4, 3, 2, 5], "reverse between")
    head = build_from_array([1, 2, 3, 4, 5])
    all_pass &= expect(traverse(reverse_k_group(head, 2)), [2, 1, 4, 3, 5], "reverse k group")

    print("== merging ==")
    l1 = build_from_array([1, 3, 5])
    l2 = build_from_array([2, 4, 6])
    all_pass &= expect(traverse(merge_two_lists(l1, l2)), [1, 2, 3, 4, 5, 6], "merge two")
    lists = [build_from_array([1, 4, 5]), build_from_array([1, 3, 4]), build_from_array([2, 6])]
    all_pass &= expect(traverse(merge_k_lists(lists)), [1, 1, 2, 3, 4, 4, 5, 6], "merge k")
    head = build_from_array([4, 2, 1, 3])
    all_pass &= expect(traverse(sort_list(head)), [1, 2, 3, 4], "sort list")

    print("== intersection ==")
    common = build_from_array([8, 9, 10])
    list_a = build_from_array([1, 2, 3])
    list_b = build_from_array([4, 5])
    tail_a, tail_b = list_a, list_b
    while tail_a.next:
        tail_a = tail_a.next
    while tail_b.next:
        tail_b = tail_b.next
    tail_a.next = common
    tail_b.next = common
    all_pass &= expect(get_intersection_node(list_a, list_b).val, 8, "intersection")
    list_a2 = build_from_array([1, 2, 3])
    list_b2 = build_from_array([4, 5])
    tail_a2, tail_b2 = list_a2, list_b2
    while tail_a2.next:
        tail_a2 = tail_a2.next
    while tail_b2.next:
        tail_b2 = tail_b2.next
    tail_a2.next = common
    tail_b2.next = common
    all_pass &= expect(get_intersection_node_trick(list_a2, list_b2).val, 8, "intersection trick")
    all_pass &= expect(get_intersection_node(build_from_array([1]), build_from_array([2])), None, "no intersection")

    print("== duplicates / add / rotate ==")
    all_pass &= expect(traverse(delete_duplicates(build_from_array([1, 1, 2, 3, 3]))), [1, 2, 3], "delete duplicates")
    n1 = build_from_array([2, 4, 3])
    n2 = build_from_array([5, 6, 4])
    all_pass &= expect(traverse(add_two_numbers(n1, n2)), [7, 0, 8], "add two numbers")
    all_pass &= expect(traverse(rotate_right(build_from_array([1, 2, 3, 4, 5]), 2)), [4, 5, 1, 2, 3], "rotate right")

    print("== LRU cache ==")
    cache = LRUCache(2)
    cache.put(1, 1)
    cache.put(2, 2)
    all_pass &= expect(cache.get(1), 1, "lru get 1")
    cache.put(3, 3)  # evicts 2
    all_pass &= expect(cache.get(2), -1, "lru evicted 2")
    cache.put(4, 4)  # evicts 1
    all_pass &= expect(cache.get(1), -1, "lru evicted 1")
    all_pass &= expect(cache.get(3), 3, "lru get 3")
    all_pass &= expect(cache.get(4), 4, "lru get 4")

    print()
    print("ALL TESTS PASSED" if all_pass else "SOME TESTS FAILED")
    return 0 if all_pass else 1


if __name__ == "__main__":
    raise SystemExit(main())
