"""Stacks & Queues — complete interview implementation (Python).

Run:  python3 stacks-queues/stacks_queues.py
"""

from collections import deque


# ---------------------------------------------------------------------------
# Core data structures
# ---------------------------------------------------------------------------

class Stack:
    """LIFO — last in, first out. Backed by a Python list."""

    def __init__(self):
        self._data = []

    def push(self, x):
        self._data.append(x)

    def pop(self):
        return self._data.pop()

    def peek(self):
        return self._data[-1]

    def is_empty(self):
        return len(self._data) == 0

    def size(self):
        return len(self._data)


class Queue:
    """FIFO — first in, first out. Backed by collections.deque."""

    def __init__(self):
        self._data = deque()

    def enqueue(self, x):
        self._data.append(x)

    def dequeue(self):
        return self._data.popleft()

    def peek(self):
        return self._data[0]

    def is_empty(self):
        return len(self._data) == 0

    def size(self):
        return len(self._data)


class Deque:
    """Double-ended queue — O(1) push/pop at both ends."""

    def __init__(self):
        self._data = deque()

    def push_front(self, x):
        self._data.appendleft(x)

    def push_back(self, x):
        self._data.append(x)

    def pop_front(self):
        return self._data.popleft()

    def pop_back(self):
        return self._data.pop()

    def is_empty(self):
        return len(self._data) == 0


class MonotonicStack:
    """Maintains a strictly-increasing stack; O(n) amortized over n pushes.

    Useful for 'next greater/smaller element' style problems.
    """

    def __init__(self):
        self._data = []

    def push_keep_increasing(self, x):
        """Pop all elements > x, then push x. Stack stays increasing."""
        while self._data and self._data[-1] > x:
            self._data.pop()
        self._data.append(x)

    def peek(self):
        return self._data[-1]

    def is_empty(self):
        return len(self._data) == 0


# ---------------------------------------------------------------------------
# Interview patterns
# ---------------------------------------------------------------------------

def next_greater_element(nums):
    """For each element, the next strictly-greater element to its right (-1 if none).

    O(n): each element pushed and popped at most once.
    """
    result = [-1] * len(nums)
    stack = []  # indices with no greater element found yet (decreasing values)
    for i, x in enumerate(nums):
        while stack and nums[stack[-1]] < x:
            result[stack.pop()] = x
        stack.append(i)
    return result


def is_valid_parentheses(s):
    """LC 20 — matching (), [], {} in the right order."""
    pairs = {')': '(', ']': '[', '}': '{'}
    stack = []
    for ch in s:
        if ch in pairs:
            if not stack or stack[-1] != pairs[ch]:
                return False
            stack.pop()
        else:
            stack.append(ch)
    return not stack


class MinStack:
    """LC 155 — push/pop/top/getMin all in O(1)."""

    def __init__(self):
        self._stack = []      # values
        self._mins = []       # running minimum at each depth

    def push(self, val):
        self._stack.append(val)
        self._mins.append(val if not self._mins else min(val, self._mins[-1]))

    def pop(self):
        self._stack.pop()
        self._mins.pop()

    def top(self):
        return self._stack[-1]

    def get_min(self):
        return self._mins[-1]


def daily_temperatures(temps):
    """LC 739 — days until a warmer temperature, per day. Monotonic stack."""
    result = [0] * len(temps)
    stack = []  # indices waiting for a warmer day
    for i, t in enumerate(temps):
        while stack and temps[stack[-1]] < t:
            j = stack.pop()
            result[j] = i - j
        stack.append(i)
    return result


def max_sliding_window(nums, k):
    """LC 239 — max of every k-length window. Monotonic deque of indices."""
    result = []
    dq = deque()  # indices, decreasing values; front is the window max
    for i, x in enumerate(nums):
        while dq and nums[dq[-1]] <= x:
            dq.pop()
        dq.append(i)
        if dq[0] <= i - k:          # expired index
            dq.popleft()
        if i >= k - 1:              # window complete
            result.append(nums[dq[0]])
    return result


def eval_rpn(tokens):
    """LC 150 — evaluate Reverse Polish Notation (operators after operands)."""
    stack = []
    for tok in tokens:
        if tok in ('+', '-', '*', '/'):
            b = stack.pop()
            a = stack.pop()
            if tok == '+':
                stack.append(a + b)
            elif tok == '-':
                stack.append(a - b)
            elif tok == '*':
                stack.append(a * b)
            else:
                stack.append(int(a / b))  # truncate toward zero
        else:
            stack.append(int(tok))
    return stack[0]


def valid_stack_sequences(pushed, popped):
    """LC 946 — can popped be produced by push/pop operations on pushed?"""
    stack = []
    i = 0
    for x in pushed:
        stack.append(x)
        while stack and stack[-1] == popped[i]:
            stack.pop()
            i += 1
    return not stack


# ---------------------------------------------------------------------------
# Tests
# ---------------------------------------------------------------------------

def expect(actual, expected, name):
    ok = actual == expected
    print(f"  [{'PASS' if ok else 'FAIL'}] {name}: got {actual}, expected {expected}")
    return ok


def main():
    all_pass = True

    print("== stack / queue / deque basics ==")
    s = Stack()
    for x in (1, 2, 3):
        s.push(x)
    all_pass &= expect(s.pop(), 3, "stack LIFO pop")
    all_pass &= expect(s.peek(), 2, "stack peek")
    all_pass &= expect(s.size(), 2, "stack size")
    all_pass &= expect(s.is_empty(), False, "stack not empty")

    q = Queue()
    for x in (1, 2, 3):
        q.enqueue(x)
    all_pass &= expect(q.dequeue(), 1, "queue FIFO dequeue")
    all_pass &= expect(q.peek(), 2, "queue peek")

    d = Deque()
    d.push_front(1)
    d.push_back(2)
    d.push_front(0)
    all_pass &= expect(d.pop_front(), 0, "deque pop front")
    all_pass &= expect(d.pop_back(), 2, "deque pop back")

    print("== monotonic stack ==")
    ms = MonotonicStack()
    for x in (3, 1, 2):
        ms.push_keep_increasing(x)
    all_pass &= expect(ms.peek(), 2, "monotonic stack top after 3,1,2")

    print("== next greater element ==")
    all_pass &= expect(next_greater_element([4, 5, 2, 25]),
                       [5, 25, 25, -1], "NGE basic")
    all_pass &= expect(next_greater_element([2, 1, 3]),
                       [3, 3, -1], "NGE with smaller then bigger")

    print("== valid parentheses ==")
    all_pass &= expect(is_valid_parentheses("()[]{}"), True, "balanced")
    all_pass &= expect(is_valid_parentheses("([)]"), False, "crossed brackets")
    all_pass &= expect(is_valid_parentheses("(]"), False, "mismatched close")
    all_pass &= expect(is_valid_parentheses(""), True, "empty is balanced")

    print("== min stack ==")
    m = MinStack()
    for x in (-2, 0, -3):
        m.push(x)
    all_pass &= expect(m.get_min(), -3, "min after -2,0,-3")
    m.pop()
    all_pass &= expect(m.top(), 0, "top after pop")
    all_pass &= expect(m.get_min(), -2, "min after popping -3")

    print("== daily temperatures ==")
    all_pass &= expect(daily_temperatures([73, 74, 75, 71, 69, 72, 76, 73]),
                       [1, 1, 4, 2, 1, 1, 0, 0], "days to warmer")

    print("== max sliding window ==")
    all_pass &= expect(max_sliding_window([1, 3, -1, -3, 5, 3, 6, 7], 3),
                       [3, 3, 5, 5, 6, 7], "sliding window max")

    print("== eval RPN ==")
    all_pass &= expect(eval_rpn(["2", "1", "+", "3", "*"]), 9, "RPN (2+1)*3")
    all_pass &= expect(eval_rpn(["10", "6", "9", "3", "+", "-11", "*", "/", "*", "17", "+", "5", "+"]),
                       22, "RPN long")

    print("== validate stack sequences ==")
    all_pass &= expect(valid_stack_sequences([1, 2, 3, 4, 5], [4, 5, 3, 2, 1]),
                       True, "valid sequence")
    all_pass &= expect(valid_stack_sequences([1, 2, 3, 4, 5], [4, 3, 5, 1, 2]),
                       False, "invalid sequence")

    print()
    print("ALL TESTS PASSED" if all_pass else "SOME TESTS FAILED")
    return 0 if all_pass else 1


if __name__ == "__main__":
    raise SystemExit(main())
