# Python Fundamentals - Fast Track for Interviews

## Table of Contents
1. [Why Python for Interviews](#why-python-for-interviews)
2. [Running Python](#running-python)
3. [Variables & Data Types](#variables--data-types)
4. [Built-in Data Structures](#built-in-data-structures)
5. [Control Flow](#control-flow)
6. [Functions](#functions)
7. [Comprehensions & Generators](#comprehensions--generators)
8. [Common DSA Building Blocks](#common-dsa-building-blocks)
9. [Useful Built-ins & Modules](#useful-built-ins--modules)
10. [OOP in Python](#oop-in-python)
11. [Common Interview Patterns](#common-interview-patterns)
12. [Performance Pitfalls](#performance-pitfalls)
13. [Cheat Sheet](#cheat-sheet)

---

## Why Python for Interviews

- **Concise**: Express algorithms in ~⅓ the lines of C++/Java.
- **Batteries included**: `list`, `dict`, `set`, `heapq`, `deque`, `bisect` cover most DSA needs natively.
- **No boilerplate**: No includes, no `main()` required, no type declarations (but you can add hints).
- **Dynamic typing + duck typing**: Focus on logic, not memory management.

```python
# C++ style binary search takes ~15 lines; Python:
import bisect
idx = bisect.bisect_left(sorted_list, target)   # O(log n)

# C++ priority_queue with custom comparator takes ~10 lines; Python:
import heapq
heapq.heappush(heap, item)
smallest = heapq.heappop(heap)                  # O(log n)
```

**Interview tip**: Know the standard library — it's the difference between solving a problem and re-implementing infrastructure.

---

## Running Python

```bash
# Run a script
python3 script.py

# Interactive REPL (great for quick testing)
python3

# Check version
python3 --version

# Type checking (optional, but great for interviews)
python3 -m mypy script.py
```

### Program Structure

```python
# No main() required, but use this pattern for clean scripts
def main():
    print("Hello, World!")

if __name__ == "__main__":
    main()

# Reading input (common on interview platforms like LeetCode/HackerRank)
# Typical input: first line "5", second line "1 2 3 4 5"
n = int(input())                       # "5" -> 5
arr = list(map(int, input().split()))  # "1 2 3 4 5" -> [1, 2, 3, 4, 5]
```

---

## Variables & Data Types

### Dynamic Typing

```python
x = 42          # int (arbitrary precision - no overflow!)
x = 3.14        # float (64-bit IEEE 754)
x = "hello"     # str
x = True        # bool
x = None        # NoneType (like null)

# Reassigning to a different type is allowed
x = [1, 2, 3]   # now a list
```

**Python note**: No `int`/`long` distinction — integers are arbitrary precision, so no overflow in DSA problems. `float` follows IEEE 754 like C++ `double`.

### Type Hints (annotations)

```python
def add(a: int, b: int) -> int:
    return a + b

age: int = 25
name: str = "Alice"

from typing import List, Dict, Optional
def process(nums: List[int], config: Optional[Dict[str, int]] = None) -> List[int]:
    ...
```

**Interview tip**: Use type hints — they document intent, catch bugs with `mypy`, and impress interviewers. They're optional at runtime.

### Common Conversions

```python
int("42")            # 42 (string to int)
str(42)              # "42"
float("3.14")        # 3.14
int(3.9)             # 3 (truncates toward zero)
ord("A")             # 65 (char to ASCII)
chr(65)              # "A"
list("abc")          # ['a', 'b', 'c']
bool(0)              # False; bool("") -> False; bool([]) -> False
```

### Truthiness (critical for interviews)

```python
# Falsy values - memorize these!
# None, False, 0, 0.0, "", [], (), {}, set()
# EVERYTHING else is truthy

if []:            # False
    pass
if [0]:           # True! (non-empty list)
    pass
if "":            # False
    pass
```

---

## Built-in Data Structures

This is the **most important section for DSA**. Python's built-ins ARE your DSA toolkit.

### List (dynamic array = C++ vector)

```python
arr = [1, 2, 3]

# Common ops
arr.append(4)            # O(1) amortized  -> [1,2,3,4]
arr.pop()                # O(1)            -> removes 4
arr.pop(0)               # O(n) - slow! remove from front
arr.insert(0, 0)         # O(n) - slow!
arr[0]                   # O(1) access
arr[-1]                  # last element
arr[1:3]                 # slice -> [2,3]  (copy, O(k))
arr[::-1]                # reverse copy
arr.sort()               # O(n log n) in-place
arr.sort(reverse=True)   # descending
sorted(arr)              # returns new sorted list
arr.reverse()            # in-place reverse
len(arr)                 # size
x in arr                 # O(n) membership (use set for O(1))
arr.index(x)             # O(n) first index
arr.count(x)             # O(n) count
min(arr), max(arr), sum(arr)   # O(n) each
```

```python
# 2D lists (matrices) - classic bug source
matrix = [[0] * 3 for _ in range(3)]   # CORRECT - 3 separate rows
bad = [[0] * 3] * 3                    # WRONG - 3 references to the SAME row!

matrix[0][0] = 1
print(matrix)   # [[1,0,0],[0,0,0],[0,0,0]]
print(bad[0] is bad[1])  # True - they're the same list object!
```

**Interview gotcha**: `[0] * 3` repeats the element — fine for immutables (`int`), catastrophic for mutable objects (`list`, `dict`). Always use a comprehension for 2D arrays.

### Tuple (immutable list)

```python
t = (1, 2, 3)
t[0]          # 1
# t[0] = 5    # TypeError - immutable

# Uses: returning multiple values, dict keys, fixed records
point = (x, y) = (3, 4)     # tuple unpacking

# Sort a list of tuples - sorts by first element, then second
pairs = [(2, "b"), (1, "a"), (2, "a")]
pairs.sort()                # [(1,'a'), (2,'a'), (2,'b')]

# Sort by second element (key function)
pairs.sort(key=lambda p: p[1])   # [(2,'a'),(1,'a'),(2,'b')]
```

### Dict (hash map = C++ unordered_map)

```python
d = {}
d["key"] = 1
d.get("missing", 0)          # 0 (default, no KeyError)
d.setdefault("key", 0)       # set only if missing, return value
d["key"]                     # 1
"key" in d                   # O(1) membership
del d["key"]                 # remove
d.keys(), d.values(), d.items()   # views (iterate directly)

# Iterating
for k, v in d.items():
    print(k, v)

# Counting (classic interview pattern)
from collections import Counter
counts = Counter("aabbbcc")   # Counter({'b':3,'a':2,'c':2})
counts["a"]                   # 2
counts.most_common(1)         # [('b', 3)]

# Counter is a dict subclass - works everywhere a dict does
```

```python
# Defaultdict - auto-initialize missing keys (graph adjacency!)
from collections import defaultdict

graph = defaultdict(list)
graph[0].append(1)   # no KeyError - creates [] automatically

# Default value via callable:
counts = defaultdict(int)     # missing -> 0
nested = defaultdict(list)    # missing -> []
```

**Dict ordering**: Since Python 3.7, dicts preserve **insertion order** — useful for LRU-cache-style problems.

### Set (hash set = C++ unordered_set)

```python
s = set([1, 2, 2, 3])    # {1, 2, 3} - deduplicates
s.add(4)                 # O(1)
s.remove(4)              # O(1) - KeyError if missing
s.discard(4)             # O(1) - safe
1 in s                   # O(1) membership - the big win over list
len(s)

# Set algebra
a = {1, 2, 3}
b = {2, 3, 4}
a | b    # union:        {1,2,3,4}
a & b    # intersection: {2,3}
a - b    # difference:   {1}
a ^ b    # symmetric:    {1,4}

# Deduplicate while preserving order:
seen = set()
unique = [x for x in arr if not (x in seen or seen.add(x))]
```

### String (immutable)

```python
s = "hello"
s[0]                 # 'h'
s[1:4]               # 'ell'
len(s)

# Common ops
s.upper(), s.lower()          # case
s.strip()                     # trim whitespace
s.split(",")                  # ['a','b'] - default splits on any whitespace
",".join(["a", "b"])          # 'a,b' (join is O(n) total - use it!)
s.startswith("he"), s.endswith("lo")
s.find("ll")                  # 2, or -1
s.replace("l", "L")           # 'heLLo' (returns new string)
s.isalpha(), s.isdigit(), s.isalnum()
s[::-1]                       # reverse string

# Strings are immutable - "modifying" creates new strings
# Building strings in a loop: use a list + join, NOT +=
# BAD:  s += c  (O(n²) total)
# GOOD: "".join(chars)  (O(n))
```

---

## Control Flow

```python
# if / elif / else
x = 10
if x > 0:
    print("positive")
elif x == 0:
    print("zero")
else:
    print("negative")

# Ternary
result = "even" if x % 2 == 0 else "odd"

# for loop with range
for i in range(5):        # 0..4
    pass
for i in range(2, 8, 2):  # 2,4,6 (start, stop, step)
    pass
for i in range(5, 0, -1): # 5,4,3,2,1
    pass

# Iterate with index (enumerate)
for i, val in enumerate(arr):
    print(i, val)

# Iterate two lists together (zip)
for a, b in zip(list1, list2):
    pass

# while loop
i = 0
while i < 10:
    i += 1

# break / continue / else
for n in range(2, 10):
    for x in range(2, n):
        if n % x == 0:
            break
    else:
        print(n, "is prime")   # else runs if NO break
```

**Interview tip**: The `for...else` construct is unique to Python and appears in "find if any" problems.

---

## Functions

```python
# Basic
def add(a, b):
    return a + b

# Default + keyword arguments
def greet(name, greeting="Hello", punctuation="!"):
    return f"{greeting}, {name}{punctuation}"

greet("Alice")                     # Hello, Alice!
greet("Bob", punctuation="?")      # Hello, Bob?
greet(name="Cara", greeting="Hi")  # Hi, Cara!

# *args (variable positional) and **kwargs (variable keyword)
def log(level, *messages, **meta):
    print(level, messages, meta)

log("INFO", "start", "end", user="alice")
# INFO ('start', 'end') {'user': 'alice'}

# Lambdas (anonymous functions)
square = lambda x: x * x
sorted(arr, key=lambda x: x[1])   # sort by second element

# Nested functions & closures
def counter():
    count = 0
    def increment():
        nonlocal count     # required to modify outer variable
        count += 1
        return count
    return increment

# Function as first-class object (pass/store them)
def apply(fn, x):
    return fn(x)
apply(square, 5)   # 25
```

### Parameter Passing (pass-by-reference for objects)

```python
def modify(lst):
    lst.append(99)      # mutates the caller's list!

def reassign(lst):
    lst = [1, 2, 3]     # rebinds local name - caller unaffected!

arr = [0]
modify(arr)             # arr is now [0, 99]
reassign(arr)           # arr is STILL [0, 99]
```

**Interview gotcha**: Python passes object **references by value**. Mutating an object affects the caller; rebinding the name does not. Use `return` to give back new values.

---

## Comprehensions & Generators

These are **Python's superpower** for DSA code — every interviewer expects you to know them.

```python
# List comprehension
squares = [x * x for x in range(10)]              # [0,1,4,...,81]
evens = [x for x in range(10) if x % 2 == 0]      # with filter
matrix_flat = [v for row in matrix for v in row]  # flatten (nested)

# Dict comprehension
squares_dict = {x: x * x for x in range(5)}       # {0:0, 1:1, 2:4, ...}

# Set comprehension
unique_squares = {x * x for x in arr}

# Generator expression (lazy - doesn't build the whole list)
total = sum(x * x for x in range(10**6))   # memory-efficient

# Generator function (yield)
def fibonacci():
    a, b = 0, 1
    while True:
        yield a
        a, b = b, a + b

fib = fibonacci()
[next(fib) for _ in range(7)]   # [0,1,1,2,3,5,8]
```

**Performance**: List comprehensions are faster than `for` loops (C-level execution). Generators avoid materializing huge lists — critical for memory-heavy problems.

---

## Common DSA Building Blocks

### Stack (LIFO) - just use a list

```python
stack = []
stack.append(1)        # push  -> O(1)
stack.append(2)
stack.pop()            # pop   -> O(1) -> 2
stack[-1]              # peek  -> O(1)
len(stack) == 0        # empty check
```

### Queue (FIFO) - use deque, NOT list

```python
from collections import deque

q = deque()
q.append(1)            # enqueue -> O(1)
q.append(2)
q.popleft()            # dequeue -> O(1)  (list.pop(0) is O(n)!) -> 1
q[0]                   # peek front -> 2
len(q) == 0            # empty check -> False

# deque also does stack + double-ended ops:
q.appendleft(0)        # O(1) -> deque([0, 2])
q.append(3)            # O(1) -> deque([0, 2, 3])
q.pop()                # O(1) -> 3
```

**Interview tip**: `deque` is the BFS queue. `list.pop(0)` in a BFS is O(n) and will TLE.

### Priority Queue / Min-Heap

```python
import heapq

heap = []
heapq.heappush(heap, 5)     # O(log n)
heapq.heappush(heap, 2)
heapq.heappush(heap, 8)
heapq.heappop(heap)         # 2 - O(log n)  (always smallest)
heap[0]                     # peek min

# Max-heap: negate values
heapq.heappush(heap, -x)      # push -x
max_val = -heapq.heappop(heap)

# Heapify existing list in O(n)
heapq.heapify(arr)

# nlargest / nsmallest (k = small: O(n log k))
heapq.nlargest(3, arr)      # top 3
heapq.nsmallest(2, arr)     # bottom 2

# Tuples in heap - compares first element
heapq.heappush(heap, (dist, node))   # Dijkstra-style
```

### Binary Search

```python
import bisect

arr = [1, 3, 3, 5, 7]
bisect.bisect_left(arr, 3)    # 1 - first position to insert 3 (keeps order)
bisect.bisect_right(arr, 3)   # 3 - after all 3s
bisect.bisect(arr, 3)         # 3 - alias for bisect_right

# Manual binary search (when you need custom logic)
def binary_search(nums, target):
    lo, hi = 0, len(nums) - 1
    while lo <= hi:
        mid = (lo + hi) // 2
        if nums[mid] == target:
            return mid
        elif nums[mid] < target:
            lo = mid + 1
        else:
            hi = mid - 1
    return -1
```

### Sorting

```python
arr.sort()                              # in-place, O(n log n), stable
sorted(arr)                             # returns new list

# Custom sort keys
students.sort(key=lambda s: s.grade, reverse=True)
words.sort(key=len)                     # by length
points.sort(key=lambda p: (p[0], p[1])) # by x then y

# Stable sort - keeps original order for ties
# functools.cmp_to_key converts old-style comparators
from functools import cmp_to_key
arr.sort(key=cmp_to_key(lambda a, b: a - b))  # equivalent to default
```

---

## Useful Built-ins & Modules

### Math

```python
import math

math.floor(3.7)      # 3
math.ceil(3.2)       # 4
math.sqrt(16)        # 4.0
math.pow(2, 10)      # 1024.0
math.gcd(12, 18)     # 6  (math.lcm in 3.9+)
math.inf, -math.inf  # infinity (useful for DP initialization)
abs(-5)              # 5
max(1, 2, 3), min(1, 2, 3)
pow(2, 10, 1000)     # 24 - modular exponentiation O(log n)!
```

### itertools (permutations, combinations - classic interview tools)

```python
import itertools

list(itertools.permutations([1, 2, 3]))        # 6 permutations
list(itertools.combinations([1, 2, 3], 2))     # [(1,2),(1,3),(2,3)]
list(itertools.product([0, 1], repeat=2))      # Cartesian product
itertools.chain(*lists)                        # flatten iterables
```

### functools

```python
from functools import lru_cache

@lru_cache(maxsize=None)
def fib(n):
    return n if n < 2 else fib(n - 1) + fib(n - 2)
# Memoized recursion - one decorator turns exponential DFS into DP!
# Use on ALL recursive DSA solutions (fib, grid paths, edit distance...)

from functools import reduce
product = reduce(lambda a, b: a * b, [1, 2, 3, 4])   # 24
```

**Interview tip**: `lru_cache` on a recursive function = top-down DP in one line. This is the #1 Python trick for DSA.

### Arrays & Matrices

```python
# Prefix sums (range sum queries)
prefix = [0]
for x in arr:
    prefix.append(prefix[-1] + x)
# sum(arr[i:j]) == prefix[j] - prefix[i]   # O(1) range sums

# Matrix transpose
transposed = list(zip(*matrix))

# Rotate/reflect helpers (use slices)
reversed_rows = [row[::-1] for row in matrix]
```

### Deep Copy

```python
import copy
shallow = copy.copy(obj)      # copies references (nested objects shared)
deep = copy.deepcopy(obj)     # independent copy - use for backtracking state!
```

**Interview gotcha**: For backtracking (permutations, subsets, N-queens), you MUST copy the path when storing it: `solutions.append(path[:])` — otherwise the stored list mutates later.

---

## OOP in Python

### Class Basics

```python
class BankAccount:
    interest_rate = 0.02          # class attribute (shared)

    def __init__(self, owner, balance=0):   # constructor
        self.owner = owner                  # instance attribute
        self._balance = balance             # "protected" by convention

    def deposit(self, amount):
        self._balance += amount
        return self._balance

    @property
    def balance(self):              # getter - attribute-style access
        return self._balance

    @balance.setter
    def balance(self, value):       # setter with validation
        if value < 0:
            raise ValueError("Balance cannot be negative")
        self._balance = value

    @staticmethod
    def validate_amount(amount):    # no self/cls - utility
        return amount > 0

    @classmethod
    def from_string(cls, data):     # gets cls - alternative constructor
        owner, bal = data.split(",")
        return cls(owner, float(bal))

acc = BankAccount("Alice", 1000)
acc.deposit(500)
print(acc.balance)        # 1500 (uses property getter)
acc.balance = 2000        # uses setter
```

### Inheritance & Polymorphism

```python
class Animal:
    def __init__(self, name):
        self.name = name

    def speak(self):                    # overridable (everything is virtual)
        raise NotImplementedError


class Dog(Animal):
    def speak(self):                    # override
        return f"{self.name} barks!"


class Cat(Animal):
    def speak(self):
        return f"{self.name} meows!"


animals = [Dog("Rex"), Cat("Whiskers")]
for a in animals:
    print(a.speak())    # runtime dispatch - polymorphism
```

### Dunder (Magic) Methods

```python
class Point:
    def __init__(self, x, y):
        self.x, self.y = x, y

    def __repr__(self):            # developer-facing string (print/debug)
        return f"Point({self.x}, {self.y})"

    def __eq__(self, other):       # == support
        return self.x == other.x and self.y == other.y

    def __hash__(self):            # usable in sets/dict keys (must pair with __eq__)
        return hash((self.x, self.y))

    def __lt__(self, other):       # < support (enables sorting!)
        return (self.x, self.y) < (other.x, other.y)

    def __add__(self, other):      # + support
        return Point(self.x + other.x, self.y + other.y)

p1, p2 = Point(1, 2), Point(1, 2)
p1 == p2           # True (without __eq__, this is False - identity!)
sorted([Point(2,1), Point(1,2)])   # works via __lt__
```

**Interview gotcha**: Without `__eq__`, `==` compares identity. If you define `__eq__` and use objects in sets/dicts, you MUST define `__hash__` too.

### Enums & Dataclasses (clean, modern Python)

```python
from enum import Enum

class Color(Enum):
    RED = 1
    GREEN = 2
    BLUE = 3

Color.RED.name    # 'RED'
Color.RED.value   # 1

from dataclasses import dataclass

@dataclass
class Node:                       # auto __init__, __repr__, __eq__
    val: int
    left: "Node" = None
    right: "Node" = None

n = Node(1)                       # clean tree-node definition
```

---

## Common Interview Patterns

### Two Pointers

```python
# Palindrome check
def is_palindrome(s):
    lo, hi = 0, len(s) - 1
    while lo < hi:
        if s[lo] != s[hi]:
            return False
        lo += 1
        hi -= 1
    return True

# Sorted two-sum style
def two_sum_sorted(nums, target):
    lo, hi = 0, len(nums) - 1
    while lo < hi:
        total = nums[lo] + nums[hi]
        if total == target:
            return [lo, hi]
        elif total < target:
            lo += 1
        else:
            hi -= 1
    return []
```

### Sliding Window

```python
# Fixed-size window max (or any aggregate)
from collections import deque

def max_sliding(nums, k):
    out, dq = [], deque()
    for i, x in enumerate(nums):
        while dq and nums[dq[-1]] <= x:   # keep decreasing
            dq.pop()
        dq.append(i)
        if dq[0] <= i - k:                # evict out-of-window
            dq.popleft()
        if i >= k - 1:
            out.append(nums[dq[0]])
    return out

# Variable-size window (longest substring with at most k distinct)
def longest_k_distinct(s, k):
    from collections import Counter
    counts = Counter()
    lo = 0
    best = 0
    for hi, ch in enumerate(s):
        counts[ch] += 1
        while len(counts) > k:
            counts[s[lo]] -= 1
            if counts[s[lo]] == 0:
                del counts[s[lo]]
            lo += 1
        best = max(best, hi - lo + 1)
    return best
```

### Graph Traversal

```python
from collections import deque

def bfs(graph, start):
    visited = {start}
    q = deque([start])
    while q:
        node = q.popleft()
        for nxt in graph[node]:
            if nxt not in visited:
                visited.add(nxt)
                q.append(nxt)
    return visited

def dfs_iterative(graph, start):
    visited = {start}
    stack = [start]
    while stack:
        node = stack.pop()
        for nxt in graph[node]:
            if nxt not in visited:
                visited.add(nxt)
                stack.append(nxt)
    return visited

def dfs_recursive(graph, node, visited=None):
    if visited is None:
        visited = set()
    visited.add(node)
    for nxt in graph[node]:
        if nxt not in visited:
            dfs_recursive(graph, nxt, visited)
    return visited
```

### Top-Down DP with lru_cache

```python
from functools import lru_cache

# Grid paths: count ways from (0,0) to (m-1,n-1)
@lru_cache(maxsize=None)
def ways(r, c):
    if r == 0 and c == 0:
        return 1
    if r < 0 or c < 0:
        return 0
    return ways(r - 1, c) + ways(r, c - 1)

# Iterative (bottom-up) is preferred for performance, but lru_cache
# is the fastest path to a correct solution in an interview.
```

### Backtracking

```python
def subsets(nums):
    result = []
    def backtrack(start, path):
        result.append(path[:])          # COPY the path!
        for i in range(start, len(nums)):
            path.append(nums[i])
            backtrack(i + 1, path)
            path.pop()                  # undo (backtrack)
    backtrack(0, [])
    return result

# subsets([1,2,3]) -> [[],[1],[1,2],[1,2,3],[1,3],[2],[2,3],[3]]
```

### Bit Manipulation

```python
x & (x - 1)        # clears lowest set bit - count set bits trick
x & -x             # isolates lowest set bit
x | 1              # set bit 0
(x >> i) & 1       # get bit i
x ^ y              # XOR - find the single non-duplicate number

# Count set bits
bin(x).count("1")  # or use int.bit_count() in 3.10+
x.bit_count()      # Python 3.10+
```

---

## Performance Pitfalls

```python
# ❌ BAD - O(n) per op -> O(n²) total
arr = []
for i in range(10**5):
    arr.insert(0, i)          # insert at front is O(n)!

# ✅ GOOD - O(1) per op
arr = []
for i in range(10**5):
    arr.append(i)             # append is O(1)
arr.reverse()                 # O(n) once, not O(n²)

# ❌ BAD - O(n²) string building
s = ""
for ch in chars:
    s += ch

# ✅ GOOD - O(n)
s = "".join(chars)

# ❌ BAD - O(n) membership in a hot loop
for x in many:
    if x in big_list:         # list membership is O(n)
        pass                  # (illustration - body omitted)

# ✅ GOOD - O(1) membership
big_set = set(big_list)
for x in many:
    if x in big_set:
        pass                  # (illustration - body omitted)

# ❌ BAD - popping front of a list as a queue
while q:
    x = q.pop(0)              # O(n) each -> O(n²)

# ✅ GOOD - O(1) queue
q = deque(q)
while q:
    x = q.popleft()

# ❌ BAD - modifying a list while iterating it
for x in arr:
    if condition(x):
        arr.remove(x)         # skips elements / index issues

# ✅ GOOD - build a new list
arr = [x for x in arr if not condition(x)]
```

---

## Cheat Sheet

```
Data structure        Python           Time complexity
─────────────────────────────────────────────────────
Dynamic array         list            append O(1), index O(1), insert-front O(n)
Stack                 list            append/pop O(1)
Queue                 deque           append/popleft O(1)
Priority queue        heapq           push/pop O(log n)
Hash map              dict            get/set O(1)
Hash set              set             add/contains O(1)
Ordered dict          dict (3.7+)     insertion-ordered
Count map             Counter         O(1) per op
Defaults map          defaultdict     O(1) per op
Binary search         bisect          O(log n)
Sort                  list.sort()     O(n log n)
```

```
Key built-ins to memorize:
  len()  range()  enumerate()  zip()  sorted()  reversed()  min()  max()  sum()
  map()  filter()  any()  all()  abs()  pow()  bin()  ord()  chr()
```

```
One-liners worth knowing:
  dedupe_preserve_order = dict.fromkeys(arr)
  flatten = [v for row in m for v in row]
  reverse_string = s[::-1]
  is_anagram = Counter(a) == Counter(b)
  transpose = list(zip(*m))
  max_key_by_value = max(d, key=d.get)
  gcd_pair = math.gcd(a, b)
```

```
Interview do's and don'ts:
  ✓ Use lru_cache for top-down DP
  ✓ Use deque for BFS
  ✓ Use heapq for "k smallest/largest"
  ✓ Use Counter for frequency problems
  ✓ Copy with path[:] in backtracking
  ✗ Don't use list.pop(0) - use deque
  ✗ Don't build strings with +=
  ✗ Don't mutate while iterating
  ✗ Don't forget sets for O(1) membership
```

---

*Last Updated: August 2026*
