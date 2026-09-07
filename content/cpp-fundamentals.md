# C++ Fundamentals - Fast Track

## Table of Contents
1. [Program Structure](#program-structure)
2. [Variables & Data Types](#variables--data-types)
3. [Operators](#operators)
4. [Control Flow](#control-flow)
5. [Functions](#functions)
6. [Arrays & Strings](#arrays--strings)
7. [Pointers & References](#pointers--references)
8. [STL Containers](#stl-containers)
9. [Algorithms & Utilities](#algorithms--utilities)
10. [Classes & OOP](#classes--oop)
11. [Inheritance](#inheritance)
12. [Modern C++ (C++11/14/17)](#modern-c-c111417)
13. [Common Interview Patterns](#common-interview-patterns)
14. [Cheat Sheet](#cheat-sheet)

---

## Program Structure

### Minimal Program

```cpp
#include <iostream>

int main() {
    std::cout << "Hello, World!" << std::endl;
    return 0;
}
```

### Compile & Run

```bash
# Compile
g++ -std=c++17 -o program program.cpp

# Run
./program
```

### Essential Headers (memorize these)

| Header | Purpose | Provides |
|--------|---------|----------|
| `<iostream>` | Input/Output | `cout`, `cin`, `endl` |
| `<vector>` | Dynamic array | `vector<T>` |
| `<string>` | Strings | `string` |
| `<algorithm>` | Sorting, searching | `sort`, `reverse`, `max`, `min`, `binary_search` |
| `<queue>` | Queues | `queue`, `priority_queue`, `deque` |
| `<stack>` | Stack | `stack` |
| `<unordered_map>` | Hash map | `unordered_map`, `unordered_set` |
| `<map>` | Ordered map | `map`, `set` |
| `<climits>` | Limits | `INT_MAX`, `INT_MIN` |
| `<numeric>` | Numeric ops | `accumulate`, `iota` |
| `<functional>` | Lambdas & functors | `function`, `greater<>` |
| `<tuple>` | Tuples | `tuple`, `make_tuple` |
| `<limits>` | Type limits | `numeric_limits<T>::max()` |

---

## Variables & Data Types

### Primitive Types

```cpp
#include <iostream>

int main() {
    // Integer types
    int a = 42;              // 4 bytes, range ~±2.1 billion
    long b = 42L;            // 8 bytes on 64-bit
    long long c = 42LL;      // 8 bytes
    short d = 42;            // 2 bytes
    unsigned int e = 42;     // non-negative only (doubles range)

    // Floating point
    float f = 3.14f;         // 4 bytes (add f suffix)
    double g = 3.14;         // 8 bytes (default for decimals)

    // Other types
    char h = 'A';            // 1 byte
    bool i = true;           // true / false (0 or 1)
    auto j = 42;             // type deduced: int

    // Print
    std::cout << a << " " << g << " " << h << std::endl;
    return 0;
}
```

### Type Ranges

```cpp
#include <iostream>
#include <climits>

int main() {
    std::cout << "int max: " << INT_MAX << std::endl;      // 2147483647
    std::cout << "int min: " << INT_MIN << std::endl;      // -2147483648
    std::cout << "long long max: " << LLONG_MAX << std::endl;
    return 0;
}
```

### Constants

```cpp
const int MAX_N = 100000;       // C-style constant
constexpr int SQUARE(int x) { return x * x; }  // Compile-time evaluation

// Convention: UPPER_CASE for constants
const int MOD = 1e9 + 7;
```

---

## Operators

### Arithmetic

```cpp
int a = 10, b = 3;
int sum = a + b;      // 13
int diff = a - b;     // 7
int prod = a * b;     // 30
int quot = a / b;     // 3 (integer division truncates)
int rem = a % b;      // 1 (modulo)
double real = 10.0 / 3.0;  // 3.33333

// Increment/Decrement
int x = 5;
int y = x++;   // y = 5, x = 6 (post-increment: use then increment)
int z = ++x;   // x = 7, z = 7 (pre-increment: increment then use)
```

### Comparison & Logical

```cpp
// Comparison: == != < > <= >=
bool eq = (a == b);   // false
bool ne = (a != b);   // true

// Logical: && || !
bool result = (a > 5 && b < 5);   // true AND
bool result2 = (a > 5 || b > 5);  // true OR
bool result3 = !(a > 5);          // false NOT

// Short-circuit: && stops if left is false, || stops if left is true
```

### Bitwise

```cpp
int a = 12;   // 1100 in binary
int b = 10;   // 1010 in binary

int and_op = a & b;   // 1000 = 8
int or_op = a | b;    // 1110 = 14
int xor_op = a ^ b;   // 0110 = 6
int not_op = ~a;      // ...0011 (inverts all bits)
int shift_l = a << 1; // 11000 = 24 (multiply by 2)
int shift_r = a >> 1; // 110 = 6 (divide by 2)

// Common interview uses:
// Check if bit k is set:  (n >> k) & 1
// Set bit k:              n |= (1 << k)
// Clear bit k:            n &= ~(1 << k)
// Toggle bit k:           n ^= (1 << k)
// Check power of 2:       n > 0 && (n & (n - 1)) == 0
// Count set bits:         __builtin_popcount(n)
```

---

## Control Flow

### If/Else

```cpp
int score = 85;

if (score >= 90) {
    std::cout << "A";
} else if (score >= 80) {
    std::cout << "B";
} else {
    std::cout << "C";
}
```

### Switch

```cpp
char grade = 'B';

switch (grade) {
    case 'A':
        std::cout << "Excellent";
        break;   // Don't forget break!
    case 'B':
        std::cout << "Good";
        break;
    case 'C':
        std::cout << "Average";
        break;
    default:
        std::cout << "Unknown";
}
```

### Loops

```cpp
// For loop
for (int i = 0; i < 10; i++) {
    std::cout << i << " ";
}

// Range-based for (C++11) - most common in interviews
std::vector<int> nums = {1, 2, 3, 4, 5};
for (int num : nums) {
    std::cout << num << " ";
}
// Output: 1 2 3 4 5

// With reference (modify in place)
for (int& num : nums) {
    num *= 2;
}

// While loop
int i = 0;
while (i < 10) {
    i++;
}

// Do-while (always runs at least once)
int j = 0;
do {
    j++;
} while (j < 10);

// Break / Continue
for (int i = 0; i < 10; i++) {
    if (i == 3) continue;   // skip 3
    if (i == 7) break;      // stop at 7
    std::cout << i << " ";  // 0 1 2 4 5 6
}
```

---

## Functions

### Basic Functions

```cpp
#include <iostream>
#include <vector>
#include <algorithm>
using namespace std;

// Return type, name, parameters
int add(int a, int b) {
    return a + b;
}

// Void return
void printArray(const vector<int>& arr) {
    for (int x : arr) cout << x << " ";
    cout << endl;
}

// Default parameters
int power(int base, int exp = 2) {
    int result = 1;
    for (int i = 0; i < exp; i++) result *= base;
    return result;
}

// Function overloading (same name, different params)
int area(int side) { return side * side; }                    // square
int area(int length, int width) { return length * width; }    // rectangle

int main() {
    cout << add(3, 4) << endl;        // 7
    cout << power(3) << endl;         // 9 (exp defaults to 2)
    cout << power(2, 3) << endl;      // 8
    cout << area(5) << endl;          // 25
    cout << area(5, 6) << endl;       // 30
    return 0;
}
```

### Pass by Value vs Reference

```cpp
#include <iostream>
using namespace std;

// By value - COPY (original unchanged)
void byValue(int x) { x = 100; }

// By reference - original modified
void byReference(int& x) { x = 100; }

// Const reference - no copy, no modification (PREFERRED for large objects)
void print(const vector<int>& vec) {
    for (int x : vec) cout << x << " ";
    cout << endl;
}

int main() {
    int a = 5;
    byValue(a);
    cout << a << endl;     // 5 (unchanged)

    byReference(a);
    cout << a << endl;     // 100 (modified)

    return 0;
}
```

### Lambda Functions (C++11)

```cpp
#include <iostream>
#include <vector>
#include <algorithm>
using namespace std;

int main() {
    // Basic lambda: [capture](params) -> return_type { body }
    auto square = [](int x) { return x * x; };
    cout << square(5) << endl;  // 25

    // Capture by value [=] and reference [&]
    int multiplier = 10;
    auto multiply = [=](int x) { return x * multiplier; };   // capture by value
    auto increment = [&](int x) { multiplier += x; };        // capture by reference

    // Lambda with sort - CRITICAL for interviews
    vector<int> nums = {5, 2, 8, 1, 9};
    sort(nums.begin(), nums.end(), [](int a, int b) {
        return a > b;  // descending
    });
    // nums = [9, 8, 5, 2, 1]

    // Sort pairs by second element
    vector<pair<int, int>> pairs = {{1, 5}, {2, 3}, {3, 1}};
    sort(pairs.begin(), pairs.end(), [](auto& a, auto& b) {
        return a.second < b.second;
    });
    // pairs = [{3,1}, {2,3}, {1,5}]

    return 0;
}
```

---

## Arrays & Strings

### C-Style Arrays (use only for fixed-size)

```cpp
int arr[5] = {1, 2, 3, 4, 5};       // fixed size 5
int matrix[3][3] = {{1,2,3}, {4,5,6}, {7,8,9}};

// arr decays to pointer in functions - prefer std::vector!
```

### Vector (dynamic array - USE THIS)

```cpp
#include <iostream>
#include <vector>
#include <algorithm>
using namespace std;

int main() {
    // Declaration
    vector<int> v1;                    // empty
    vector<int> v2(5);                 // 5 zeros
    vector<int> v3(5, 10);             // 5 tens
    vector<int> v4 = {1, 2, 3, 4, 5};  // initializer list
    vector<vector<int>> grid(3, vector<int>(3, 0));  // 2D: 3x3 zeros

    // Operations
    v4.push_back(6);          // add to end: [1,2,3,4,5,6]
    v4.pop_back();            // remove end: [1,2,3,4,5]
    v4.size();                // number of elements: 5
    v4.empty();               // is empty: false
    v4.front();               // first element: 1
    v4.back();                // last element: 5
    v4[2];                    // access index 2: 3 (no bounds check)
    v4.at(2);                 // access with bounds check

    // Insert/erase (O(n) - slow)
    v4.insert(v4.begin() + 1, 99);   // insert at index 1
    v4.erase(v4.begin() + 2);        // erase at index 2

    // Sort (O(n log n))
    sort(v4.begin(), v4.end());                 // ascending
    sort(v4.begin(), v4.end(), greater<int>()); // descending

    // Reverse
    reverse(v4.begin(), v4.end());

    // Find min/max
    auto it = min_element(v4.begin(), v4.end());
    int minVal = *it;
    int maxVal = *max_element(v4.begin(), v4.end());

    // Sum
    int sum = accumulate(v4.begin(), v4.end(), 0);

    // Binary search (must be sorted)
    sort(v4.begin(), v4.end());
    bool found = binary_search(v4.begin(), v4.end(), 3);
    auto lower = lower_bound(v4.begin(), v4.end(), 3);  // first >= 3
    auto upper = upper_bound(v4.begin(), v4.end(), 3);  // first > 3
    int lowerIdx = lower - v4.begin();                  // index

    // Clear / resize
    v4.clear();                 // empty the vector
    v4.resize(10, -1);          // resize to 10, fill new with -1

    return 0;
}
```

### 2D Vector - Interview Pattern

```cpp
#include <iostream>
#include <vector>
using namespace std;

int main() {
    // Matrix
    vector<vector<int>> matrix = {
        {1, 2, 3},
        {4, 5, 6},
        {7, 8, 9}
    };

    int rows = matrix.size();       // 3
    int cols = matrix[0].size();    // 3

    // Iterate
    for (int i = 0; i < rows; i++) {
        for (int j = 0; j < cols; j++) {
            cout << matrix[i][j] << " ";
        }
        cout << endl;
    }

    // Initialize all zeros
    vector<vector<int>> dp(4, vector<int>(4, 0));

    return 0;
}
```

### Strings

```cpp
#include <iostream>
#include <string>
#include <algorithm>
using namespace std;

int main() {
    // Declaration
    string s1 = "hello";
    string s2(5, 'a');              // "aaaaa"
    string s3 = s1 + " " + s2;      // concatenation

    // Operations
    s1.size();          // 5
    s1.length();        // 5 (same as size)
    s1.empty();         // false
    s1[0];              // 'h'
    s1.back();          // 'o'
    s1.front();         // 'h'
    s1.substr(1, 3);    // "ell" (pos, length)
    s1.find("ell");     // 1 (position or string::npos if not found)
    s1.find("xyz") == string::npos;  // true (not found check)

    // Character operations
    isalpha('a');       // true
    isdigit('5');       // true
    islower('a');       // true
    isupper('A');       // true
    tolower('A');       // 'a'
    toupper('a');       // 'A'

    // Sort characters
    sort(s1.begin(), s1.end());   // "ehllo"

    // Reverse
    reverse(s1.begin(), s1.end());

    // Convert string to int
    int num = stoi("123");        // 123
    long num2 = stol("123456789");

    // Convert int to string
    string str = to_string(123);  // "123"

    // Iterate characters
    for (char c : s1) {
        cout << c << " ";
    }

    // Character frequency counting (common pattern)
    string text = "interview";
    vector<int> freq(26, 0);
    for (char c : text) {
        freq[c - 'a']++;
    }

    // Fast string input
    string line;
    getline(cin, line);   // reads entire line including spaces

    return 0;
}
```

---

## Pointers & References

### References (safer, preferred)

```cpp
#include <iostream>
using namespace std;

int main() {
    int x = 10;
    int& ref = x;    // ref is an alias for x
    ref = 20;        // changes x to 20
    cout << x << endl;  // 20

    return 0;
}
```

### Pointers

```cpp
#include <iostream>
using namespace std;

int main() {
    int x = 10;
    int* ptr = &x;        // ptr stores address of x
    cout << *ptr << endl; // 10 (dereference)
    *ptr = 20;            // change x through pointer
    cout << x << endl;    // 20

    // Null pointer
    int* p = nullptr;

    // Pointer arithmetic (arrays)
    int arr[] = {10, 20, 30};
    int* ap = arr;
    cout << *(ap + 1) << endl;  // 20

    // new/delete (avoid in interviews - use STL)
    int* heapInt = new int(5);
    delete heapInt;

    return 0;
}
```

### Pointer vs Reference

| | Pointer | Reference |
|---|---------|-----------|
| Syntax | `int* p = &x` | `int& r = x` |
| Nullable | Yes (`nullptr`) | No |
| Reassignment | Yes | No (binds once) |
| Dereference | `*p` | automatic |
| Common use | Dynamic memory, optional | Function parameters |

---

## STL Containers

### Pair

```cpp
#include <utility>
#include <iostream>
using namespace std;

int main() {
    pair<int, int> p = {3, 4};
    p.first;    // 3
    p.second;   // 4
    auto [a, b] = p;  // structured binding (C++17)

    pair<string, int> person = {"Alice", 30};

    // Sort pairs (sorts by first, then second)
    vector<pair<int, int>> points = {{2, 3}, {1, 5}, {1, 2}};
    sort(points.begin(), points.end());
    // [{1,2}, {1,5}, {2,3}]

    return 0;
}
```

### Stack

```cpp
#include <stack>
#include <iostream>
using namespace std;

int main() {
    stack<int> st;
    st.push(1);        // push
    st.push(2);
    st.top();          // peek: 2
    st.pop();          // remove top (returns void!)
    st.empty();        // false
    st.size();         // 1

    // Common pattern: iterate stack
    while (!st.empty()) {
        cout << st.top() << " ";
        st.pop();
    }

    return 0;
}
```

### Queue & Deque

```cpp
#include <queue>
#include <deque>
#include <iostream>
using namespace std;

int main() {
    // FIFO queue
    queue<int> q;
    q.push(1);
    q.push(2);
    q.front();   // 1
    q.back();    // 2
    q.pop();     // remove front (returns void)

    // BFS pattern
    // q.pop() removes FRONT

    // Deque (double-ended queue)
    deque<int> dq;
    dq.push_back(1);
    dq.push_front(0);
    dq.pop_back();
    dq.pop_front();

    return 0;
}
```

### Priority Queue (Heap)

```cpp
#include <queue>
#include <vector>
#include <iostream>
using namespace std;

int main() {
    // MAX heap (default) - largest on top
    priority_queue<int> maxHeap;
    maxHeap.push(3);
    maxHeap.push(1);
    maxHeap.push(5);
    maxHeap.top();   // 5
    maxHeap.pop();   // removes 5

    // MIN heap - use greater<>
    priority_queue<int, vector<int>, greater<int>> minHeap;
    minHeap.push(3);
    minHeap.push(1);
    minHeap.push(5);
    minHeap.top();   // 1

    // Pair with custom ordering (Dijkstra pattern)
    priority_queue<pair<int, int>, vector<pair<int, int>>, greater<>> pq;
    pq.push({0, 0});   // {distance, node} - min distance on top

    return 0;
}
```

### Unordered Map (Hash Map)

```cpp
#include <unordered_map>
#include <iostream>
using namespace std;

int main() {
    unordered_map<string, int> freq;
    
    // Insert/update
    freq["apple"] = 5;
    freq["banana"] = 3;
    freq["apple"]++;          // now 6

    // Check existence
    if (freq.count("apple")) {           // 0 or 1
        cout << "exists";
    }
    if (freq.find("apple") != freq.end()) {  // iterator check
        cout << "exists";
    }

    // Access
    int val = freq["apple"];   // 6
    // CAREFUL: freq["xyz"] CREATES entry with 0 if missing!

    // Use find to avoid creating
    auto it = freq.find("xyz");
    if (it != freq.end()) {
        cout << it->second;
    }

    // Iterate
    for (auto& [key, val] : freq) {
        cout << key << ": " << val << endl;
    }

    // Erase
    freq.erase("apple");

    // Common interview pattern: count frequencies
    vector<int> nums = {1, 2, 2, 3, 3, 3};
    unordered_map<int, int> counts;
    for (int n : nums) counts[n]++;

    // Sort map by value (convert to vector of pairs)
    vector<pair<int, int>> items(counts.begin(), counts.end());
    sort(items.begin(), items.end(), [](auto& a, auto& b) {
        return a.second > b.second;  // sort by frequency desc
    });

    return 0;
}
```

### Unordered Set

```cpp
#include <unordered_set>
#include <iostream>
using namespace std;

int main() {
    unordered_set<int> seen;
    
    seen.insert(1);
    seen.insert(2);
    seen.insert(1);      // duplicate ignored

    seen.count(1);       // 1 (exists)
    seen.count(5);       // 0 (not exists)
    seen.erase(1);

    seen.size();         // 1

    // Iterate
    for (int x : seen) {
        cout << x << " ";
    }

    // Common pattern: visited set for graph traversal
    // unordered_set<int> visited;
    // visited.insert(node);
    // if (!visited.count(neighbor)) { ... }

    return 0;
}
```

### Map & Set (Ordered - sorted)

```cpp
#include <map>
#include <set>
#include <iostream>
using namespace std;

int main() {
    // Ordered map (sorted by key) - O(log n) operations
    map<string, int> scores;
    scores["bob"] = 85;
    scores["alice"] = 92;
    // Iterates in sorted key order: alice, bob

    // Ordered set (sorted unique values)
    set<int> nums = {5, 1, 3, 1, 3};
    // {1, 3, 5} - sorted, unique

    // Set operations
    nums.insert(4);
    nums.erase(1);
    nums.count(3);           // 1
    nums.lower_bound(3);     // iterator to first >= 3
    nums.upper_bound(3);     // iterator to first > 3

    return 0;
}
```

### When to use which?

| Container | Ordered | Duplicates | Ops | Use case |
|-----------|---------|------------|-----|----------|
| `vector` | Yes | Yes | O(1) push/access | Default choice |
| `unordered_map` | No | Keys unique | O(1) avg | Fast lookup |
| `map` | Yes | Keys unique | O(log n) | Sorted keys |
| `unordered_set` | No | No | O(1) avg | Membership |
| `set` | Yes | No | O(log n) | Sorted unique |
| `stack` | - | - | O(1) top | LIFO |
| `queue` | - | - | O(1) front | FIFO |
| `priority_queue` | - | - | O(log n) push/pop | Heaps |

---

## Algorithms & Utilities

### Sorting

```cpp
#include <vector>
#include <algorithm>
using namespace std;

// Basic sort
vector<int> nums = {5, 2, 8, 1, 9};
sort(nums.begin(), nums.end());                    // ascending
sort(nums.begin(), nums.end(), greater<int>());    // descending

// Sort with custom comparator
vector<vector<int>> intervals = {{1, 3}, {8, 10}, {2, 6}};
sort(intervals.begin(), intervals.end(), [](const vector<int>& a, const vector<int>& b) {
    return a[0] < b[0];  // sort by start time
});

// Partial sort (top k)
partial_sort(nums.begin(), nums.begin() + 3, nums.end());
// first 3 are the smallest

// nth_element (quickselect - O(n))
nth_element(nums.begin(), nums.begin() + 2, nums.end());
// nums[2] is the 3rd smallest, elements before are smaller

// Stable sort (preserves relative order)
stable_sort(nums.begin(), nums.end());
```

### Searching

```cpp
#include <vector>
#include <algorithm>
using namespace std;

vector<int> nums = {1, 2, 3, 3, 3, 4, 5};

// Binary search (requires sorted)
bool found = binary_search(nums.begin(), nums.end(), 3);   // true

// Lower bound: first element >= value
auto lb = lower_bound(nums.begin(), nums.end(), 3);
int lbIdx = lb - nums.begin();   // 2

// Upper bound: first element > value
auto ub = upper_bound(nums.begin(), nums.end(), 3);
int ubIdx = ub - nums.begin();   // 5

// Count occurrences
int count = ub - lb;             // 3

// Find first occurrence
auto it = find(nums.begin(), nums.end(), 4);
int idx = it - nums.begin();     // 5
```

### Min/Max/Sum

```cpp
#include <algorithm>
#include <numeric>
using namespace std;

int a = 5, b = 10;
int m = max(a, b);              // 10
int n = min(a, b);              // 5

// Multiple values (initializer list)
int largest = max({a, b, 3, 8});  // 10

// Vector min/max
vector<int> nums = {3, 1, 4, 1, 5};
int minVal = *min_element(nums.begin(), nums.end());   // 1
int maxVal = *max_element(nums.begin(), nums.end());   // 5

// Sum
int sum = accumulate(nums.begin(), nums.end(), 0);     // 14

// Count
int cnt = count(nums.begin(), nums.end(), 1);          // 2

// Fill / Assign
fill(nums.begin(), nums.end(), 0);                     // all zeros
iota(nums.begin(), nums.end(), 0);                     // 0,1,2,3,4

// Unique (removes consecutive duplicates - sort first)
sort(nums.begin(), nums.end());
auto last = unique(nums.begin(), nums.end());
nums.erase(last, nums.end());                          // deduplicated
```

### Swap / Reverse / Rotate

```cpp
int x = 1, y = 2;
swap(x, y);                      // x=2, y=1

vector<int> nums = {1, 2, 3, 4, 5};
reverse(nums.begin(), nums.end());         // 5,4,3,2,1
reverse(nums.begin() + 1, nums.begin() + 4);  // 1,4,3,2,5

// Rotate
rotate(nums.begin(), nums.begin() + 2, nums.end());
// moves first 2 to the end
```

---

## Classes & OOP

### Basic Class

```cpp
#include <iostream>
#include <string>
using namespace std;

class Student {
private:
    string name;
    int age;
    // static: shared across all instances
    static int studentCount;

public:
    // Constructor
    Student(string n, int a) : name(n), age(a) {
        studentCount++;
    }

    // Default constructor
    Student() : name("Unknown"), age(0) {
        studentCount++;
    }

    // Member functions
    void display() {
        cout << name << " (" << age << ")" << endl;
    }

    // Getters/Setters
    string getName() { return name; }
    void setName(string n) { name = n; }

    // Static function
    static int count() { return studentCount; }
};

// Define static member outside class
int Student::studentCount = 0;

int main() {
    Student s1("Alice", 20);
    Student s2;
    s1.display();          // Alice (20)
    s2.display();          // Unknown (0)
    cout << Student::count() << endl;  // 2
    return 0;
}
```

### Common Interview Class Pattern (Union-Find)

```cpp
#include <vector>
using namespace std;

class UnionFind {
public:
    vector<int> parent, rank;

    UnionFind(int n) : parent(n), rank(n, 0) {
        for (int i = 0; i < n; i++) parent[i] = i;
    }

    int find(int x) {
        if (parent[x] != x) parent[x] = find(parent[x]);  // path compression
        return parent[x];
    }

    void unite(int x, int y) {
        int px = find(x), py = find(y);
        if (px == py) return;
        if (rank[px] < rank[py]) swap(px, py);
        parent[py] = px;
        if (rank[px] == rank[py]) rank[px]++;
    }
};
```

---

## Inheritance

### Basic Inheritance

**Concept**: A derived class inherits members from a base class. `class Dog : public Animal` means "Dog is-a Animal".

```cpp
#include <iostream>
#include <string>
using namespace std;

// Base class
class Animal {
protected:                      // accessible in derived classes
    string name;
    int age;

public:
    Animal(string n, int a) : name(n), age(a) {}

    void eat() { cout << name << " is eating" << endl; }
    void sleep() { cout << name << " is sleeping" << endl; }

    virtual void makeSound() const {     // virtual = overridable
        cout << name << " makes a sound" << endl;
    }

    virtual ~Animal() {}       // virtual destructor - class has virtual funcs
};

// Derived class
class Dog : public Animal {
private:
    string breed;

public:
    Dog(string n, int a, string b) : Animal(n, a), breed(b) {}   // call base ctor

    void makeSound() const override {     // override base behavior
        cout << name << " barks: Woof!" << endl;
    }

    void fetch() { cout << name << " fetches the ball" << endl; }  // new method
};

// Another derived class
class Cat : public Animal {
public:
    Cat(string n, int a) : Animal(n, a) {}

    void makeSound() const override {
        cout << name << " meows: Meow!" << endl;
    }
};

int main() {
    Dog dog("Rex", 3, "Labrador");
    Cat cat("Whiskers", 2);

    dog.eat();            // inherited from Animal
    dog.makeSound();      // overridden: barks
    dog.fetch();          // Dog-specific

    cat.makeSound();      // overridden: meows

    // Polymorphism: treat derived as base via base pointer
    Animal* animals[] = { &dog, &cat };
    for (Animal* a : animals) {
        a->makeSound();   // calls the correct version at runtime
    }
    return 0;
}
```

### Access Specifiers

```
                    | Same Class | Derived Class | Outside
  ──────────────────┼────────────┼───────────────┼────────
  private           │    ✓       │      ✗        │    ✗
  protected         │    ✓       │      ✓        │    ✗
  public            │    ✓       │      ✓        │    ✓
```

- `private` members: hidden even from derived classes
- `protected` members: inherited but not accessible outside
- `public` members: accessible everywhere

### Inheritance Types

```cpp
class A { public: int x; protected: int y; private: int z; };

class B : public A {};      // x: public,   y: protected   (most common)
class C : protected A {};   // x: protected, y: protected
class D : private A {};     // x: private,  y: private
```

**Rule of thumb**: Always use `public` inheritance — it represents the "is-a" relationship.

### Constructors & Destructors in Inheritance

```cpp
#include <iostream>
using namespace std;

class Base {
public:
    Base() { cout << "Base constructed" << endl; }
    virtual ~Base() { cout << "Base destroyed" << endl; }
};

class Derived : public Base {
public:
    Derived() : Base() { cout << "Derived constructed" << endl; }
    ~Derived() { cout << "Derived destroyed" << endl; }
};

int main() {
    Derived d;
    // Base constructed
    // Derived constructed
    // Derived destroyed    ← derived destructor runs FIRST
    // Base destroyed
    return 0;
}
```

**Key ordering rules**:
- Construction: **Base → Derived** (base constructor runs first)
- Destruction: **Derived → Base** (derived destructor runs first)

### Virtual Destructors (Critical!)

```cpp
#include <iostream>
using namespace std;

class Base {
public:
    ~Base() { cout << "Base destroyed" << endl; }      // NOT virtual
};

class Derived : public Base {
public:
    ~Derived() { cout << "Derived destroyed" << endl; } // never runs!
};

int main() {
    Base* ptr = new Derived();
    delete ptr;
    // Output: "Base destroyed" ONLY
    // Derived's destructor is NEVER called → resource leak!
    return 0;
}
```

**Rule**: If a class has **any virtual function**, it MUST have a virtual destructor. Otherwise deleting through a base pointer leaks derived resources.

### Override vs Overload

```
  Override (runtime polymorphism):      Overload (compile time):
  ┌────────────────────────────┐       ┌────────────────────────────┐
  │ Same signature as base     │       │ Same name, different params│
  │ virtual in base + override │       │ No virtual needed          │
  │ Decided at runtime (vtable)│       │ Decided at compile time    │
  └────────────────────────────┘       └────────────────────────────┘
```

```cpp
class Base {
public:
    virtual void draw() { }        // virtual → can be overridden
};

class Circle : public Base {
public:
    void draw() override { }       // OVERRIDE: same signature, virtual
    void draw(int radius) { }      // OVERLOAD: same name, different params
};
```

### Common Interview Pattern: Base-Class Containers

```cpp
#include <iostream>
#include <vector>
using namespace std;

class Payment {
public:
    virtual void pay(double amount) const = 0;   // pure virtual = abstract
    virtual ~Payment() {}
};

class CreditCard : public Payment {
public:
    void pay(double amount) const override {
        cout << "Credit card charged $" << amount << endl;
    }
};

class PayPal : public Payment {
public:
    void pay(double amount) const override {
        cout << "PayPal transferred $" << amount << endl;
    }
};

int main() {
    vector<Payment*> payments = { new CreditCard, new PayPal };

    for (Payment* p : payments) {
        p->pay(50.0);   // polymorphic dispatch
    }
    // Credit card charged $50
    // PayPal transferred $50

    for (Payment* p : payments) delete p;
    return 0;
}
```

### Abstract Classes & Interfaces

**Concept**: An abstract class is a class that **cannot be instantiated** — it exists to be inherited from. It becomes abstract when it contains at least one **pure virtual function** (`= 0`).

```
  ┌────────────────────────────────────────────────────────────┐
  │ Abstract class (can't instantiate)                         │
  │  - has ≥1 pure virtual function (virtual ... = 0)          │
  │  - can have regular methods & data members too             │
  │  - derived classes MUST implement the pure virtuals        │
  │    (or they're abstract too)                               │
  └────────────────────────────────────────────────────────────┘
```

#### Pure Virtual Function (Abstract Method)

```cpp
#include <iostream>
using namespace std;

class Shape {
public:
    // Pure virtual function - "= 0" makes the class abstract
    virtual double area() const = 0;

    // Abstract classes can still have concrete (non-virtual) methods
    void describe() const {
        cout << "I am a shape with area " << area() << endl;
    }

    // ALWAYS virtual destructor in polymorphic base classes
    virtual ~Shape() {}
};

// Derived class must implement the pure virtual function
class Circle : public Shape {
    double radius;
public:
    Circle(double r) : radius(r) {}
    double area() const override { return 3.14159 * radius * radius; }
};

int main() {
    // Shape s;              // ERROR: cannot instantiate abstract class
    // Shape* p = new Shape; // ERROR: cannot instantiate abstract class

    Circle c(5.0);
    cout << c.area() << endl;      // 78.5398
    c.describe();                  // concrete method from base works

    Shape* s = &c;                 // but pointer-to-abstract IS allowed
    cout << s->area() << endl;     // polymorphic call
    return 0;
}
```

#### Rules for Abstract Classes

| Rule | Explanation |
|------|-------------|
| **Cannot instantiate** | `Shape s;` → compile error |
| **Must implement all pure virtuals** | Derived class that doesn't is still abstract |
| **Can have concrete methods** | `describe()` above is usable by all derived classes |
| **Can have data members** | `protected:` fields shared with derived classes |
| **Can have constructors** | Called by derived constructors (via initializer list) |
| **Virtual destructor required** | Otherwise deleting via base pointer leaks |

#### Interface (Abstract Class with ONLY pure virtuals)

```cpp
#include <iostream>
using namespace std;

// "Interface" = abstract class with ONLY pure virtual methods
// (no data members, no concrete methods) - defines a contract
class ILogger {                      // I prefix = interface convention
public:
    virtual void log(const string& msg) = 0;
    virtual void error(const string& msg) = 0;
    virtual ~ILogger() {}
};

// Any class implementing the interface can be used interchangeably
class ConsoleLogger : public ILogger {
public:
    void log(const string& msg) override {
        cout << "[INFO] " << msg << endl;
    }
    void error(const string& msg) override {
        cout << "[ERROR] " << msg << endl;
    }
};

class FileLogger : public ILogger {
public:
    void log(const string& msg) override {
        cout << "[FILE] " << msg << endl;   // pretend: write to file
    }
    void error(const string& msg) override {
        cout << "[FILE-ERR] " << msg << endl;
    }
};

// Accept the INTERFACE, not the concrete class (Dependency Inversion)
void process(ILogger& logger) {
    logger.log("Processing started");
    logger.error("Something went wrong");
}

int main() {
    ConsoleLogger console;
    FileLogger file;

    process(console);   // works with any implementation
    process(file);      // zero changes needed to process()
    return 0;
}
```

#### Abstract Class vs Interface (C++)

```
  Abstract class:                        Interface (all pure virtual):
  ┌────────────────────────────┐        ┌────────────────────────────┐
  │ virtual void draw() = 0;   │        │ virtual void draw() = 0;   │
  │ virtual double area() = 0; │        │ virtual void resize() = 0; │
  │                            │        │                            │
  │ int color;       ← data    │        │ (no data members)          │
  │ void fill() { }  ← impl    │        │ (no concrete methods)      │
  └────────────────────────────┘        └────────────────────────────┘
```

**Key differences in C++:**
- C++ has **no `interface` keyword** — an interface is just an abstract class with only pure virtual functions
- A class can inherit from **multiple interfaces** (multiple inheritance works when bases are abstract)

```cpp
#include <iostream>
using namespace std;

// Multiple interfaces (C++ multiple inheritance)
class IDrawable {
public:
    virtual void draw() = 0;
    virtual ~IDrawable() {}
};

class ISerializable {
public:
    virtual string toJSON() = 0;
    virtual ~ISerializable() {}
};

// Implements both contracts
class GameCharacter : public IDrawable, public ISerializable {
public:
    void draw() override { cout << "Drawing character" << endl; }
    string toJSON() override { return "{\"type\":\"character\"}"; }
};

int main() {
    GameCharacter hero;

    IDrawable* drawable = &hero;        // usable as drawable
    ISerializable* serializable = &hero; // AND as serializable

    drawable->draw();
    cout << serializable->toJSON() << endl;
    return 0;
}
```

#### Abstract Class vs Concrete Class

| | Abstract | Concrete |
|---|----------|----------|
| Instantiable | ❌ No | ✅ Yes |
| Pure virtual functions | ✅ Has ≥1 | ❌ None |
| Purpose | Blueprint / contract | Actual usable objects |
| Derived classes | Must implement pure virtuals | Can override optionally |

#### Interview Checklist

```
  ✓ Can you instantiate an abstract class? → No (compile error)
  ✓ What makes a class abstract? → At least one pure virtual ( = 0 )
  ✓ Can abstract classes have concrete methods? → Yes
  ✓ Can abstract classes have data members? → Yes
  ✓ What must derived classes do? → Implement all pure virtuals
  ✓ Why virtual destructor? → Correct cleanup via base pointer
  ✓ How to simulate interface in C++? → Abstract class with only = 0 methods
  ✓ Multiple interfaces? → Multiple inheritance of abstract classes
```

**Note**: Full OOP coverage (encapsulation, abstraction, polymorphism, is-a vs has-a) is in the **[OOP & Design Patterns](oop-design-patterns.md)** guide, and the five SOLID principles are in the **[SOLID Principles](solid-principles.md)** guide.

---

## Modern C++ (C++11/14/17)

### Auto & Structured Bindings

```cpp
#include <map>
#include <tuple>
using namespace std;

auto x = 42;                       // int
auto name = string("hello");       // string

// Structured bindings (C++17)
map<string, int> scores;
for (auto& [key, value] : scores) {
    cout << key << ": " << value;
}

auto [a, b] = tuple<int, int>(1, 2);  // a=1, b=2
```

### Range-based For Loop

```cpp
vector<int> nums = {1, 2, 3};
for (int n : nums) { /* read only */ }
for (int& n : nums) { n *= 2; }          // modify
for (const int& n : nums) { /* no copy */ }
```

### Lambda

```cpp
// [capture](params) -> return_type { body }
auto f = [](int x) -> int { return x * 2; };

// Capture specifics
int y = 10;
auto g = [y]() { return y; };            // capture y by value
auto h = [&y]() { y++; };                // capture y by reference
auto i = [=]() { /* all by value */ };
auto j = [&]() { /* all by reference */ };
```

### `using` vs `typedef`

```cpp
using ll = long long;              // C++11 (preferred)
typedef long long ll;              // C style

using Pair = pair<int, int>;
using AdjList = vector<vector<pair<int, int>>>;
```

### `nullptr` and `constexpr`

```cpp
int* p = nullptr;                  // instead of NULL

constexpr int fib(int n) {
    return n <= 1 ? n : fib(n - 1) + fib(n - 2);
}
// Computed at compile time
```

---

## Common Interview Patterns

### Pattern 1: Fast I/O

```cpp
#include <iostream>
using namespace std;

int main() {
    ios_base::sync_with_stdio(false);
    cin.tie(NULL);
    // These make cin/cout as fast as scanf/printf
    // Never mix with scanf/printf after this!

    int n;
    cin >> n;   // fast input
    return 0;
}
```

### Pattern 2: Sliding Window

```cpp
#include <vector>
#include <iostream>
using namespace std;

// Find max sum of subarray of size k
int maxSumSubarray(const vector<int>& nums, int k) {
    int windowSum = 0, maxSum = 0;
    
    // First window
    for (int i = 0; i < k; i++) {
        windowSum += nums[i];
    }
    maxSum = windowSum;
    
    // Slide window
    for (int i = k; i < nums.size(); i++) {
        windowSum += nums[i] - nums[i - k];
        maxSum = max(maxSum, windowSum);
    }
    return maxSum;
}
```

### Pattern 3: Two Pointers

```cpp
#include <vector>
#include <algorithm>
using namespace std;

// Find pair that sums to target (sorted array)
bool twoSumSorted(vector<int>& nums, int target) {
    sort(nums.begin(), nums.end());
    int left = 0, right = nums.size() - 1;
    
    while (left < right) {
        int sum = nums[left] + nums[right];
        if (sum == target) return true;
        if (sum < target) left++;
        else right--;
    }
    return false;
}
```

### Pattern 4: Frequency Counting

```cpp
#include <unordered_map>
#include <vector>
using namespace std;

// Most frequent element
int mostFrequent(const vector<int>& nums) {
    unordered_map<int, int> freq;
    for (int n : nums) freq[n]++;
    
    int best = nums[0], bestCount = 0;
    for (auto& [num, count] : freq) {
        if (count > bestCount) {
            bestCount = count;
            best = num;
        }
    }
    return best;
}
```

### Pattern 5: Prefix Sum

```cpp
#include <vector>
using namespace std;

// Range sum queries in O(1)
class PrefixSum {
public:
    vector<int> prefix;
    
    PrefixSum(const vector<int>& nums) {
        prefix.resize(nums.size() + 1, 0);
        for (int i = 0; i < nums.size(); i++) {
            prefix[i + 1] = prefix[i] + nums[i];
        }
    }
    
    // Sum of nums[l..r] inclusive
    int query(int l, int r) {
        return prefix[r + 1] - prefix[l];
    }
};
```

### Pattern 6: Binary Search Template

```cpp
#include <vector>
using namespace std;

// Generic binary search - find leftmost index where condition is true
int binarySearch(const vector<int>& nums, int target) {
    int left = 0, right = nums.size() - 1;
    
    while (left <= right) {
        int mid = left + (right - left) / 2;  // avoid overflow
        if (nums[mid] == target) return mid;
        if (nums[mid] < target) left = mid + 1;
        else right = mid - 1;
    }
    return -1;  // not found
}

// Find first position >= target (lower_bound)
int lowerBound(const vector<int>& nums, int target) {
    int left = 0, right = nums.size();
    while (left < right) {
        int mid = left + (right - left) / 2;
        if (nums[mid] < target) left = mid + 1;
        else right = mid;
    }
    return left;
}
```

---

## Cheat Sheet

### One-liner Essentials

```cpp
#include <iostream>
#include <vector>
#include <string>
#include <algorithm>
#include <queue>
#include <stack>
#include <unordered_map>
#include <unordered_set>
#include <climits>
#include <numeric>
using namespace std;

int main() {
    // Vector
    sort(v.begin(), v.end());
    reverse(v.begin(), v.end());
    sort(v.begin(), v.end(), greater<int>());
    int minV = *min_element(v.begin(), v.end());
    int maxV = *max_element(v.begin(), v.end());
    int sumV = accumulate(v.begin(), v.end(), 0);
    binary_search(v.begin(), v.end(), x);
    v.erase(unique(v.begin(), v.end()), v.end());

    // String
    string s = "hello";
    s.substr(1, 3);
    stoi(s);
    to_string(42);
    s.find('e');
    sort(s.begin(), s.end());

    // Map
    unordered_map<int, int> m;
    m[x]++;                 // increment
    if (m.count(x))         // exists check
    for (auto& [k, v] : m)  // iterate

    // Heap
    priority_queue<int> maxHeap;                                  // max
    priority_queue<int, vector<int>, greater<int>> minHeap;       // min
    priority_queue<pair<int,int>, vector<pair<int,int>>, greater<>> dijkstraPQ;

    // Misc
    __builtin_popcount(x);   // count set bits
    abs(x);
    max(a, b); min(a, b);
    swap(a, b);
    (n & (n - 1)) == 0;      // power of 2 check
    (n >> k) & 1;            // kth bit
    n |= (1 << k);           // set kth bit
    INT_MAX; INT_MIN;
}
```

### Time Complexity Cheat Sheet

| Operation | Complexity |
|-----------|------------|
| `vector` push_back | O(1) amortized |
| `vector` insert/erase (middle) | O(n) |
| `sort` | O(n log n) |
| `unordered_map` insert/find | O(1) avg |
| `map` insert/find | O(log n) |
| `priority_queue` push/pop | O(log n) |
| `binary_search` | O(log n) |
| `set` insert/erase | O(log n) |

### Common Pitfalls

1. **Integer overflow**: use `long long` when needed, `mid = left + (right-left)/2` not `(left+right)/2`
2. **Off-by-one**: be careful with `<=` vs `<` in loops and binary search
3. **`vector` out of bounds**: `v[n]` has no bounds check, `v.at(n)` throws
4. **`unordered_map` operator[]**: creates entry if missing - use `.find()` or `.count()` to check
5. **String index**: `s[i] - 'a'` for 0-based character index, not `s[i]`
6. **Integer division**: `5/2 == 2` (truncates). Use `5.0/2` for `2.5`
7. **`stoi` errors**: check `s.length()` before converting empty strings
8. **Forgetting `break`** in switch cases

---

*Last Updated: July 2026*
