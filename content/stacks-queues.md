# Stacks & Queues — Complete Interview Guide

## Table of Contents
1. [What are Stacks & Queues?](#what-are-stacks--queues)
2. [Stack](#stack)
3. [Queue](#queue)
4. [Deque (Double-Ended Queue)](#deque-double-ended-queue)
5. [Stack vs Queue](#stack-vs-queue)
6. [Monotonic Stack & Monotonic Deque](#monotonic-stack--monotonic-deque)
7. [Common Patterns & Problems](#common-patterns--problems)
8. [Time & Space Complexity](#time--space-complexity)
9. [Quick Reference](#quick-reference)
10. [Interview Q&A](#interview-q--a)
11. [Implementations](#implementations)

---

## What are Stacks & Queues?

**Stacks** and **queues** are the two fundamental **linear containers** that restrict *where* you can add/remove elements:

- A **stack** is **LIFO** (Last-In, First-Out) — like a stack of plates: you take the top plate first.
- A **queue** is **FIFO** (First-In, First-Out) — like a line of people: the first in line is served first.

Both are **O(1)** for the operations they allow — the restriction is what buys the constant time.

```mermaid
flowchart TD
    subgraph Stack["Stack — LIFO (push / pop at top)"]
        direction TB
        T1(("top")) --> S3(("3"))
        S3 --> S2(("2"))
        S2 --> S1(("1"))
        S1 --> SB(("bottom"))
    end
    subgraph Queue["Queue — FIFO (enqueue at back, dequeue at front)"]
        direction TB
        QF(("front")) --> Q1(("1"))
        Q1 --> Q2(("2"))
        Q2 --> Q3(("3"))
        Q3 --> QB(("back"))
    end
    Stack ~~~ Queue
```

**Why they matter in interviews:**
- **Stack** → parsing (parentheses, RPN), undo/redo, DFS, backtracking, monotonic problems ("next greater element")
- **Queue** → BFS, scheduling, buffering, sliding windows (with a deque)
- Their *restrictions* are features: knowing "only the top is accessible" is exactly what enables elegant O(n) solutions

### Where they show up in real systems
| System | Stack | Queue |
|--------|-------|-------|
| Function calls | Call stack (frames) | — |
| Undo / redo | Undo stack | — |
| Browsers | Back button history | — |
| Printers / tasks | — | Job queue |
| OS scheduling | — | Ready queue |
| Network | — | Packet buffers |
| BFS / DFS | DFS uses a stack | BFS uses a queue |

---

## Stack

A **stack** supports exactly four operations:

| Operation | Behavior | Time |
|-----------|----------|------|
| `push(x)` | Add `x` to the top | O(1) |
| `pop()` | Remove & return the top | O(1) |
| `peek()` / `top()` | Return the top without removing | O(1) |
| `isEmpty()` | Is the stack empty? | O(1) |

**Python**
```python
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
```

**C++**
```cpp
#include <stack>
// std::stack already implements push/pop/top/empty in O(1)
stack<int> stk;
stk.push(1);
int top = stk.top();   // 1
stk.pop();
```

**TypeScript**
```typescript
class Stack<T> {
    private data: T[] = [];

    push(x: T): void { this.data.push(x); }
    pop(): T { return this.data.pop()!; }
    peek(): T { return this.data[this.data.length - 1]; }
    isEmpty(): boolean { return this.data.length === 0; }
    size(): number { return this.data.length; }
}
```

### The "top of stack" invariant

Only the top element is ever visible. This means:

```
push(1)   push(2)   push(3)   pop() → 3   peek() → 2
                                            
[1]       [1,2]     [1,2,3]   [1,2]       [1,2]
                     ↑ top     ↑ top       ↑ top
```

**Interview reflex:** if a problem says "most recent", "matching", "nested", "reverse order", or "undo" — think **stack**.

---

## Queue

A **queue** supports:

| Operation | Behavior | Time |
|-----------|----------|------|
| `enqueue(x)` / `push(x)` | Add `x` to the back | O(1) |
| `dequeue()` / `pop()` | Remove & return the front | O(1) |
| `peek()` / `front()` | Return the front without removing | O(1) |
| `isEmpty()` | Is the queue empty? | O(1) |

**Python**
```python
from collections import deque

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
```

**C++**
```cpp
#include <queue>
// std::queue: push (back), pop (front), front, back, empty
queue<int> q;
q.push(1);
q.push(2);
int front = q.front();  // 1
q.pop();                // removes 1
```

**TypeScript**
```typescript
class Queue<T> {
    private data: T[] = [];

    enqueue(x: T): void { this.data.push(x); }
    dequeue(): T { return this.data.shift()!; }
    peek(): T { return this.data[0]; }
    isEmpty(): boolean { return this.data.length === 0; }
    size(): number { return this.data.length; }
}
```

> **TS caveat:** `Array.shift()` is O(n) — for interview code it's usually fine, but for heavy BFS prefer an index-based ring buffer or a library deque.

### The FIFO invariant

```
enqueue(1)   enqueue(2)   enqueue(3)   dequeue() → 1   front() → 2
                                                          
[1]          [1,2]        [1,2,3]      [2,3]           [2,3]
 ↑front      ↑front       ↑front       ↑front          ↑front
```

**Interview reflex:** if a problem says "in order", "level by level", "first come first served", "BFS", or "sliding window" — think **queue / deque**.

---

## Deque (Double-Ended Queue)

A **deque** (pronounced "deck") allows O(1) push/pop at **both ends**. It's the engine behind **monotonic-queue sliding window** problems.

| Operation | Time |
|-----------|------|
| `push_front(x)` | O(1) |
| `push_back(x)` | O(1) |
| `pop_front()` | O(1) |
| `pop_back()` | O(1) |

**Python** — `collections.deque` is a linked-list deque with O(1) at both ends.
```python
from collections import deque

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
```

**C++** — `std::deque` gives O(1) push/pop at both ends.
```cpp
#include <deque>
deque<int> dq;
dq.push_front(1);   // [1]
dq.push_back(2);    // [1, 2]
dq.pop_front();     // [2]
dq.pop_back();      // []
```

**TypeScript**
```typescript
class Deque<T> {
    private data: T[] = [];

    pushFront(x: T): void { this.data.unshift(x); }
    pushBack(x: T): void { this.data.push(x); }
    popFront(): T { return this.data.shift()!; }
    popBack(): T { return this.data.pop()!; }
    isEmpty(): boolean { return this.data.length === 0; }
}
```

> Note: `unshift`/`shift` on a plain JS array are O(n). For a real O(1) deque in TS, keep two stacks, or use an array with head/tail indices (ring buffer).

---

## Stack vs Queue

| Aspect | Stack | Queue |
|--------|-------|-------|
| Order | **LIFO** — last in, first out | **FIFO** — first in, first out |
| Add | `push` (top) | `enqueue` / `push` (back) |
| Remove | `pop` (top) | `dequeue` / `pop` (front) |
| Analogy | Stack of plates | Line of people |
| Uses | Parsing, DFS, undo, backtracking, monotonic stack | BFS, scheduling, buffering, sliding window |
| Common implementations | Array/list (append/pop at end) | Linked list, circular array, two stacks |

### Implementing a queue with two stacks

A classic interview exercise: `enqueue` into stack A; to `dequeue`, if stack B is empty, pour all of A into B (reversing), then pop B's top.

```
enqueue 1,2,3 → A = [1,2,3]
dequeue: pour A→B  →  B = [3,2,1]   pop → 1
enqueue 4      →  A = [4]
dequeue: B is non-empty → pop → 2
```

**Amortized O(1)** per operation: each element is moved at most twice.

---

## Monotonic Stack & Monotonic Deque

The **monotonic stack** is one of the most reused interview techniques. It keeps elements in **sorted order** while you scan, giving O(n) solutions to "next greater/smaller element" style problems.

### Next Greater Element — the canonical example

For each index, find the next element to the right that's strictly greater (else `-1`):

```
nums:  [4,  5,  2,  25]
NGE:   [5, 25, 25,  -1]
```

**O(n) with a decreasing stack:**

```
i=0: 4  → stack [0]
i=1: 5  → 4 < 5, pop 0, ans[0]=5 → stack [1]
i=2: 2  → stack [1,2]
i=3: 25 → 2 < 25, pop 2, ans[2]=25; 5 < 25, pop 1, ans[1]=25 → stack [3]
```

Each element is pushed once and popped once → **O(n) amortized**.

**Python**
```python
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
```

**C++**
```cpp
vector<int> nextGreaterElement(const vector<int>& nums) {
    vector<int> result(nums.size(), -1);
    stack<int> stk;  // indices with no greater element found yet
    for (int i = 0; i < (int)nums.size(); i++) {
        while (!stk.empty() && nums[stk.top()] < nums[i]) {
            result[stk.top()] = nums[i];
            stk.pop();
        }
        stk.push(i);
    }
    return result;
}
```

**TypeScript**
```typescript
function nextGreaterElement(nums: number[]): number[] {
    const result: number[] = Array(nums.length).fill(-1);
    const stack: number[] = [];  // indices with no greater element found yet
    for (let i = 0; i < nums.length; i++) {
        while (stack.length && nums[stack[stack.length - 1]] < nums[i]) {
            result[stack.pop()!] = nums[i];
        }
        stack.push(i);
    }
    return result;
}
```

### Monotonic deque for sliding-window maxima

The **monotonic deque** keeps indices with **decreasing values** — the front is always the window's max. As the window slides, expired indices pop off the front.

**Python**
```python
from collections import deque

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
```

**C++**
```cpp
vector<int> maxSlidingWindow(const vector<int>& nums, int k) {
    vector<int> result;
    deque<int> dq;  // indices, decreasing values; front is the window max
    for (int i = 0; i < (int)nums.size(); i++) {
        while (!dq.empty() && nums[dq.back()] <= nums[i]) dq.pop_back();
        dq.push_back(i);
        if (dq.front() <= i - k) dq.pop_front();   // expired index
        if (i >= k - 1) result.push_back(nums[dq.front()]);
    }
    return result;
}
```

**TypeScript**
```typescript
function maxSlidingWindow(nums: number[], k: number): number[] {
    const result: number[] = [];
    const dq: number[] = [];  // indices, decreasing values; front is the window max
    for (let i = 0; i < nums.length; i++) {
        while (dq.length && nums[dq[dq.length - 1]] <= nums[i]) dq.pop();
        dq.push(i);
        if (dq[0] <= i - k) dq.shift();         // expired index
        if (i >= k - 1) result.push(nums[dq[0]]);
    }
    return result;
}
```

**Why store indices, not values?** Because the index is how you detect expiration. `nums[i]` is recoverable from the index — the index carries more information.

---

## Common Patterns & Problems

### Pattern 1: Valid Parentheses — LC 20

Push **openers**; on a **closer**, it must match the top of the stack. Any mismatch or leftover → invalid.

**Python**
```python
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
```

**C++**
```cpp
bool isValidParentheses(const string& s) {
    stack<char> stk;
    for (char ch : s) {
        if (ch == ')' || ch == ']' || ch == '}') {
            if (stk.empty()) return false;
            char open = stk.top(); stk.pop();
            if ((ch == ')' && open != '(') ||
                (ch == ']' && open != '[') ||
                (ch == '}' && open != '{')) return false;
        } else {
            stk.push(ch);
        }
    }
    return stk.empty();
}
```

**TypeScript**
```typescript
function isValidParentheses(s: string): boolean {
    const pairs: Record<string, string> = { ')': '(', ']': '[', '}': '{' };
    const stack: string[] = [];
    for (const ch of s) {
        if (pairs[ch]) {
            if (!stack.length || stack[stack.length - 1] !== pairs[ch]) return false;
            stack.pop();
        } else {
            stack.push(ch);
        }
    }
    return stack.length === 0;
}
```

### Pattern 2: Min Stack — LC 155

Keep a **parallel stack of running minimums**. `getMin()` is then O(1) at the cost of O(n) space.

**Python**
```python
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
```

**C++**
```cpp
class MinStack {
public:
    void push(int val) {
        stk.push(val);
        mins.push(mins.empty() ? val : min(val, mins.top()));
    }
    void pop() { stk.pop(); mins.pop(); }
    int top() { return stk.top(); }
    int getMin() { return mins.top(); }

private:
    stack<int> stk;
    stack<int> mins;
};
```

**TypeScript**
```typescript
class MinStack {
    private stack: number[] = [];
    private mins: number[] = [];

    push(val: number): void {
        this.stack.push(val);
        this.mins.push(this.mins.length ? Math.min(val, this.mins[this.mins.length - 1]) : val);
    }
    pop(): void { this.stack.pop(); this.mins.pop(); }
    top(): number { return this.stack[this.stack.length - 1]; }
    getMin(): number { return this.mins[this.mins.length - 1]; }
}
```

### Pattern 3: Daily Temperatures — LC 739

"Days until a warmer day" is just **next greater element with a distance** — same monotonic stack, but record `i - j` instead of the value.

**Python**
```python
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
```

**C++**
```cpp
vector<int> dailyTemperatures(const vector<int>& temps) {
    vector<int> result(temps.size(), 0);
    stack<int> stk;  // indices waiting for a warmer day
    for (int i = 0; i < (int)temps.size(); i++) {
        while (!stk.empty() && temps[stk.top()] < temps[i]) {
            int j = stk.top(); stk.pop();
            result[j] = i - j;
        }
        stk.push(i);
    }
    return result;
}
```

**TypeScript**
```typescript
function dailyTemperatures(temps: number[]): number[] {
    const result: number[] = Array(temps.length).fill(0);
    const stack: number[] = [];  // indices waiting for a warmer day
    for (let i = 0; i < temps.length; i++) {
        while (stack.length && temps[stack[stack.length - 1]] < temps[i]) {
            const j = stack.pop()!;
            result[j] = i - j;
        }
        stack.push(i);
    }
    return result;
}
```

### Pattern 4: Evaluate RPN — LC 150

Reverse Polish Notation puts the operator **after** its operands (`"2 1 +"` = `2 + 1`). Push operands; on an operator, pop two, compute, push back.

**Python**
```python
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
```

**C++**
```cpp
int evalRPN(const vector<string>& tokens) {
    stack<int> stk;
    for (const string& tok : tokens) {
        if (tok == "+" || tok == "-" || tok == "*" || tok == "/") {
            int b = stk.top(); stk.pop();
            int a = stk.top(); stk.pop();
            if (tok == "+") stk.push(a + b);
            else if (tok == "-") stk.push(a - b);
            else if (tok == "*") stk.push(a * b);
            else stk.push(a / b);  // C++ truncates toward zero
        } else {
            stk.push(stoi(tok));
        }
    }
    return stk.top();
}
```

**TypeScript**
```typescript
function evalRPN(tokens: string[]): number {
    const stack: number[] = [];
    for (const tok of tokens) {
        if (tok === '+' || tok === '-' || tok === '*' || tok === '/') {
            const b = stack.pop()!;
            const a = stack.pop()!;
            if (tok === '+') stack.push(a + b);
            else if (tok === '-') stack.push(a - b);
            else if (tok === '*') stack.push(a * b);
            else stack.push(Math.trunc(a / b));  // truncate toward zero
        } else {
            stack.push(Number(tok));
        }
    }
    return stack[0];
}
```

### Pattern 5: Validate Stack Sequences — LC 946

Simulate: push from `pushed`; whenever the top equals the next `popped` value, pop. At the end the stack must be empty.

**Python**
```python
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
```

**C++**
```cpp
bool validStackSequences(const vector<int>& pushed, const vector<int>& popped) {
    stack<int> stk;
    int i = 0;
    for (int x : pushed) {
        stk.push(x);
        while (!stk.empty() && stk.top() == popped[i]) {
            stk.pop();
            i++;
        }
    }
    return stk.empty();
}
```

**TypeScript**
```typescript
function validStackSequences(pushed: number[], popped: number[]): boolean {
    const stack: number[] = [];
    let i = 0;
    for (const x of pushed) {
        stack.push(x);
        while (stack.length && stack[stack.length - 1] === popped[i]) {
            stack.pop();
            i++;
        }
    }
    return stack.length === 0;
}
```

---

## Time & Space Complexity

| Operation | Stack | Queue | Deque |
|-----------|-------|-------|-------|
| Add | O(1) push | O(1) enqueue | O(1) both ends |
| Remove | O(1) pop | O(1) dequeue | O(1) both ends |
| Peek | O(1) top | O(1) front | O(1) front/back |
| Search | O(n) | O(n) | O(n) |

| Pattern | Time | Space |
|---------|------|-------|
| Valid parentheses | O(n) | O(n) |
| Min stack | O(1) per op | O(n) |
| Next greater element | O(n) | O(n) |
| Daily temperatures | O(n) | O(n) |
| Max sliding window | O(n) | O(k) |
| Eval RPN | O(n) | O(n) |
| Validate stack sequences | O(n) | O(n) |
| Queue from two stacks | O(1) amortized | O(n) |

**Amortized O(1):** the two-stack queue is the classic example — most operations are O(1), the occasional "pour" costs O(n), but over n operations each element moves only twice, so the average is O(1).

---

## Quick Reference

### When to reach for a stack
- **Matching / nesting** — parentheses, HTML tags, balanced brackets
- **Reverse order** — "most recent", undo/redo, browser back
- **Parsing** — RPN, expressions, delimiters
- **DFS / backtracking** — explicit stack instead of recursion
- **Monotonic** — next/previous greater/smaller element (LC 496, 503, 739, 84)

### When to reach for a queue / deque
- **BFS** — level-order traversal, shortest path in unweighted graphs
- **Order preservation** — task scheduling, producer/consumer
- **Sliding window** — monotonic deque for window max/min (LC 239)
- **Recent N items** — buffers, caches

### Common mistakes
1. **Forgetting the empty check** — `pop()`/`top()` on an empty stack is undefined; always guard
2. **`search` vs `startsWith`-style confusion** — with stacks, mixing "is the element there" with "is the *top* right" (valid parentheses)
3. **Using a plain array for queue dequeue** — O(n) `shift()` in JS; use a deque or index-based ring buffer
4. **Monotonic stack without indices** — storing values loses the distance info you need (daily temperatures)
5. **Not popping expired indices** in sliding-window deques — stale maxima linger
6. **Two-stack queue without the "pour only when empty" check** — pouring every dequeue breaks ordering

### Problems by difficulty

**Easy**: Valid Parentheses (20), Min Stack (155), Implement Queue using Stacks (232), Backspace String Compare (844)

**Medium**: Evaluate RPN (150), Daily Temperatures (739), Next Greater Element II (503), Validate Stack Sequences (946), Max Sliding Window (239), Asteroid Collision (735)

**Hard**: Largest Rectangle in Histogram (84), Sliding Window Maximum (239, deque), Trapping Rain Water (42, stack), Basic Calculator (224)

---

## Interview Q&A

**Q1: Why is a stack LIFO and a queue FIFO?**
It's a design choice, not a law of physics — the *restriction* is the feature. Stack gives you O(1) access to the most-recent item (perfect for undo, DFS, parsing). Queue gives O(1) access to the oldest (perfect for fairness, BFS, buffering). Both trade away random access to get cheap endpoints.

**Q2: How do you implement a queue with two stacks?**
`enqueue`: push onto stack A. `dequeue`: if stack B is empty, move *all* of A onto B (reversing order), then pop B. Amortized O(1): each element moves at most twice across its lifetime.

**Q3: What is a monotonic stack and when is it useful?**
A stack that stays sorted as you push (pop until the invariant holds). It's the trick behind "next/previous greater/smaller element" in O(n) — each element is pushed and popped once, and when you pop an element you *know* the current element is its answer.

**Q4: Why store indices in the monotonic stack instead of values?**
Indices give you both the value (`nums[i]`) *and* the distance (`i - j`). Daily Temperatures needs the distance; Next Greater Element needs the value. Indices are a superset.

**Q5: How does a monotonic deque solve sliding-window maximum in O(n)?**
Maintain indices with decreasing values. The front is always the current max; new elements evict smaller/equal backs; expired indices fall off the front. Every index enters and leaves once → O(n) total, O(k) space.

**Q6: When would you prefer a linked list over an array for a queue?**
Linked list: true O(1) dequeue with no shifting, no resize, good for unknown sizes. Array (ring buffer): better cache locality, less per-node overhead, great when the max size is bounded. In interviews, either is acceptable — say *why* you chose it.

**Q7: How is recursion related to a stack?**
Every recursive call pushes a **call frame** (args, locals, return address) onto the call stack; returning pops it. That's why deep recursion → stack overflow. Converting recursion to an **explicit stack** (iterative DFS, preorder) avoids the system-limit risk and is a common interview follow-up.

**Q8: What's the time complexity of `Array.shift()` in JavaScript?**
O(n) — it reindexes the whole array. For a queue in JS, prefer an index-based array (advance `head`), two stacks, or a library deque. Python's `deque.popleft()` and C++'s `std::deque.pop_front()` are genuinely O(1).

**Q9: How do you detect a cycle in a stream of parentheses with multiple types?**
You can't with a counter alone — `([)]` has balanced counts but is invalid. The stack is mandatory: a closing bracket must match the *most recent unmatched* opener. Counters work only for a single bracket type.

**Q10: What is the largest-rectangle-in-histogram insight?**
For each bar, find the nearest smaller bar on each side — the rectangle "spans" between them. A monotonic stack finds both boundaries in one pass, giving O(n) instead of O(n²).

---

## Implementations

Full implementations available in:
- **Python**: `stacks-queues/stacks_queues.py`
- **C++**: `stacks-queues/stacks_queues.cpp`
- **TypeScript**: `stacks-queues/stacks_queues.ts`

### Running Python
```bash
python3 stacks-queues/stacks_queues.py
```

### Running C++
```bash
g++ -std=c++17 -Wall -o stacks_queues stacks-queues/stacks_queues.cpp
./stacks_queues
```
Note: The C++ file includes all necessary headers (`<iostream>`, `<string>`, `<vector>`, `<stack>`, `<queue>`, `<deque>`, `<algorithm>`, `<climits>`).

### Running TypeScript
```bash
npx ts-node stacks-queues/stacks_queues.ts
# Or compile first:
tsc --strict stacks-queues/stacks_queues.ts
node stacks_queues.js
```

---

*Last Updated: August 2026*
