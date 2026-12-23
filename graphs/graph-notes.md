# Graphs - Complete Interview Guide

## Table of Contents
1. [Fundamentals](#fundamentals)
2. [Graph Terminology](#graph-terminology)
3. [Graph Representations](#graph-representations)
4. [Traversal Algorithms](#traversal-algorithms)
5. [Shortest Path Algorithms](#shortest-path-algorithms)
6. [Minimum Spanning Tree](#minimum-spanning-tree)
7. [Topological Sort](#topological-sort)
8. [Union-Find (Disjoint Set)](#union-find-disjoint-set)
9. [Common Patterns & Problems](#common-patterns--problems)
10. [Time & Space Complexity](#time--space-complexity)
11. [Quick Reference](#quick-reference)
12. [Implementations](#implementations)

---

## Fundamentals

### What is a Graph?
A graph is a non-linear data structure consisting of **vertices (nodes)** and **edges (connections)**. Formally, G = (V, E) where V is a set of vertices and E is a set of edges.

### Visual Example

```mermaid
flowchart TD
    0(("0")) --- 1(("1"))
    0 --- 2(("2"))
    1 --- 3(("3"))
    1 --- 4(("4"))
    2 --- 3
    3 --- 5(("5"))
    4 --- 5
```

In the graph above:
- **Vertices (V)**: {0, 1, 2, 3, 4, 5} — the circles
- **Edges (E)**: {(0,1), (0,2), (1,3), (1,4), (2,3), (3,5), (4,5)} — the lines

### Types of Graphs

#### Undirected Graph
Edges have no direction. If A connects to B, B connects to A.
```mermaid
flowchart TD
    A(("A")) --- B(("B"))
    B --- D(("D"))
    D --- C(("C"))
    C --- A
```
Example: Friendship network (if A is friends with B, B is friends with A)

#### Directed Graph (Digraph)
Edges have direction. A→B doesn't mean B→A.
```mermaid
flowchart TD
    A(("A")) --> B(("B"))
    A --> C(("C"))
    D(("D")) --> C
    D --> B
```
Example: Twitter followers (A follows B, but B may not follow A)

#### Weighted Graph
Edges have a cost/weight associated with them.
```mermaid
flowchart TD
    A(("A")) -- "4" --- B(("B"))
    A -- "2" --- C(("C"))
    A -- "3" --- D(("D"))
    B -- "5" --- D
    C -- "1" --- D
```
Example: Road network (weights = distances between cities)

#### Cyclic vs Acyclic Graph
```mermaid
flowchart TD
    subgraph Cyclic["Cyclic"]
        direction TB
        A(("A")) --> B(("B"))
        B --> C(("C"))
        C --> D(("D"))
        D --> A
    end
    subgraph Acyclic["Acyclic (DAG)"]
        direction TB
        E(("A")) --> F(("B")) --> H(("D"))
        G(("C")) --> F
        G --> H
    end
```
- **Cyclic**: Contains a path that starts and ends at the same vertex (A→B→C→D→A)
- **Acyclic**: No cycles exist. A DAG (Directed Acyclic Graph) is used for dependency resolution

#### Connected vs Disconnected Graph
```mermaid
flowchart TD
    subgraph Connected["Connected"]
        direction TB
        A1(("A")) --- B1(("B"))
        B1 --- C1(("C"))
        A1 --- D1(("D"))
        D1 --- E1(("E"))
    end
    subgraph Disconnected["Disconnected"]
        direction TB
        A2(("A")) --- B2(("B"))
        C2(("C")) --- D2(("D"))
        E2(("E"))
        F2(("F"))
    end
    Connected ~~~ Disconnected
```
- **Connected**: Path exists between every pair of vertices
- **Disconnected**: Graph has multiple separate components

| Type | Description | Example |
|------|-------------|---------|
| **Undirected** | Edges have no direction | Friendship network |
| **Directed (Digraph)** | Edges have direction | Twitter followers |
| **Weighted** | Edges have associated cost/value | Road network with distances |
| **Unweighted** | Edges have no weight | Social connections |
| **Cyclic** | Contains at least one cycle | Circular dependency |
| **Acyclic** | No cycles exist | DAG - task scheduling |
| **Connected** | Path exists between every pair | Single component |
| **Disconnected** | Multiple components | Islands |

### Special Graph Types
- **Tree**: Connected acyclic graph with N nodes and N-1 edges
- **DAG**: Directed Acyclic Graph - used in scheduling, dependencies
- **Bipartite**: Vertices can be divided into two disjoint sets where every edge connects vertices from different sets
- **Complete Graph (K_n)**: Every vertex connects to every other vertex - n(n-1)/2 edges

---

## Graph Terminology

### Core Terms

| Term | Definition | In the diagram |
|------|-----------|----------------|
| **Vertex (Node)** | A fundamental unit of the graph. Represents an entity. | The circles (A, B, C, D) |
| **Edge (Link/Arc)** | A connection between two vertices. | The lines/arrows between circles |
| **Weight (Cost)** | A value assigned to an edge. Represents distance, time, cost, etc. | Number on the edge (e.g., 4) |
| **Degree** | Number of edges connected to a vertex. | A has degree 2 |
| **In-degree** | (Directed graphs) Number of edges coming **into** a vertex. | If A→B, B has in-degree 1 |
| **Out-degree** | (Directed graphs) Number of edges going **out of** a vertex. | If A→B, A has out-degree 1 |
| **Neighbor (Adjacent)** | Two vertices connected by an edge are neighbors. | A and B are neighbors |
| **Path** | A sequence of vertices where each pair is connected by an edge. | A → B → D |
| **Cycle** | A path that starts and ends at the same vertex, with no repeated edges. | A → B → D → C → A |
| **Loop (Self-loop)** | An edge that connects a vertex to itself. | A → A |
| **Subgraph** | A graph whose vertices and edges are subsets of another graph. | Just A and B with their edge |

### Path vs Cycle vs Walk

```mermaid
flowchart TD
    A(("A")) --- B(("B")) --- C(("C"))
    D(("D")) --- E(("E")) --- F(("F"))
    A --- D
    C --- F
```

- **Walk**: Any sequence of vertices connected by edges (repeats allowed)
- **Trail**: A walk with no repeated edges (vertices can repeat)
- **Path**: A walk with no repeated vertices or edges
- **Cycle**: A path that starts and ends at the same vertex

### Degree of a Vertex

```mermaid
flowchart TD
    subgraph Undirected["Undirected Graph"]
        direction TB
        A1(("A")) --- B1(("B"))
        B1 --- C1(("C"))
        C1 --- E1(("E"))
        E1 --- D1(("D"))
        D1 --- A1
    end
    subgraph Directed["Directed Graph"]
        direction TB
        A2(("A")) --> B2(("B"))
        B2 --> C2(("C"))
        C2 --> D2(("D"))
    end
    Undirected ~~~ Directed
```

- **Undirected**: Degree of A = 2, B = 2, C = 2, D = 2, E = 2
- **Directed**: In-degree of A = 0, Out-degree = 1 · In-degree of B = 1, Out-degree = 1 · In-degree of C = 1, Out-degree = 1 · In-degree of D = 1, Out-degree = 0

**Handshaking Lemma**: The sum of all vertex degrees in an undirected graph equals **2 × (number of edges)**. This is because each edge contributes to the degree of two vertices.

### Connected Components

A connected component is a maximal set of vertices where every pair is connected by a path.

```mermaid
flowchart TD
    subgraph C1["Component 1: {A, B, C}"]
        direction TB
        A1(("A")) --- B1(("B"))
        A1 --- C1n(("C"))
    end
    subgraph C2["Component 2: {D, E, F}"]
        direction TB
        D1(("D")) --- E1(("E"))
        D1 --- F1(("F"))
    end
    subgraph C3["Component 3: {G, H, I}"]
        direction TB
        G1(("G"))
        H1(("H")) --- I1(("I"))
    end
    C1 ~~~ C2
    C2 ~~~ C3
```

### Strongly Connected (Directed Graphs)

A directed graph is **strongly connected** if there's a path from every vertex to every other vertex.

```mermaid
flowchart TD
    subgraph SC["Strongly Connected"]
        direction TB
        A1(("A")) --> B1(("B"))
        B1 --> C1(("C"))
        C1 --> D1(("D"))
        D1 --> A1
    end
    subgraph NotSC["Not Strongly Connected"]
        direction TB
        A2(("A")) --> B2(("B"))
        B2 --> C2(("C"))
        B2 --> D2(("D"))
    end
    SC ~~~ NotSC
```

- **Strongly Connected**: A→B→C→D→A — all nodes reachable from each other
- **Not Strongly Connected**: Can't reach A from any other node

### Bipartite Graph

A graph whose vertices can be divided into two disjoint sets such that every edge connects a vertex from one set to the other. Can be colored with 2 colors.

```mermaid
flowchart TD
    subgraph Bip["✓ Bipartite (even cycle - can 2-color)"]
        direction TB
        A1(("A (blue)")) --- B1(("B (red)"))
        B1 --- C1(("C (blue)"))
        C1 --- D1(("D (red)"))
        D1 --- A1
    end
    subgraph NotBip["✗ Not Bipartite (odd cycle/triangle - cannot 2-color)"]
        direction TB
        A2(("A")) --- B2(("B"))
        B2 --- C2(("C"))
        C2 --- A2
    end
    Bip ~~~ NotBip
```

### Tree vs Graph

```mermaid
flowchart TD
    subgraph Tree["Tree (Special Graph)"]
        direction TB
        A1(("A")) --> B1(("B"))
        A1 --> C1(("C"))
        B1 --> D1(("D"))
        B1 --> E1(("E"))
        C1 --> F1(("F"))
    end
    subgraph General["General Graph"]
        direction TB
        A2(("A")) --- B2(("B"))
        B2 --- C2(("C"))
        A2 --- D2(("D"))
        D2 --- E2(("E"))
    end
    Tree ~~~ General
```

| | Tree (Special Graph) | General Graph |
|--|----------------------|---------------|
| Connected | ✓ Always | ✓ May be disconnected |
| Cycles | ✓ Acyclic (no cycles) | ✓ May have cycles |
| Edges | ✓ N-1 edges for N nodes | ✓ Any number of edges |
| Paths | ✓ Exactly 1 path between any two vertices | ✓ Multiple paths possible |

### Complete Graph (K_n)

Every vertex is connected to every other vertex. Has **n(n-1)/2** edges.

```mermaid
flowchart TD
    subgraph K3["K₃ (3 vertices, 3 edges)"]
        direction TB
        A1(("A")) --- B1(("B"))
        B1 --- C1(("C"))
        C1 --- A1
    end
    subgraph K4["K₄ (4 vertices, 6 edges)"]
        direction TB
        A2(("A")) --- B2(("B"))
        B2 --- C2(("C"))
        C2 --- D2(("D"))
        D2 --- A2
        A2 --- C2
        B2 --- D2
    end
    K3 ~~~ K4
```

- **K₃**: Edges = 3(2)/2 = 3
- **K₄**: Edges = 4(3)/2 = 6

---

## Graph Representations

### 1. Adjacency Matrix

**Python**
```python
# 2D matrix where matrix[i][j] = 1 (or weight) if edge exists
# Space: O(V²)

class GraphMatrix:
    def __init__(self, vertices):
        self.V = vertices
        self.matrix = [[0] * vertices for _ in range(vertices)]
    
    def add_edge(self, u, v, weight=1):
        self.matrix[u][v] = weight
        self.matrix[v][u] = weight  # Remove for directed graph
    
    def has_edge(self, u, v):
        return self.matrix[u][v] != 0
    
    def get_neighbors(self, node):
        return [i for i in range(self.V) if self.matrix[node][i] != 0]
```

**C++**
```cpp
#include <vector>
#include <queue>
#include <algorithm>

class GraphMatrix {
public:
    int V;
    vector<vector<int>> matrix;
    
    GraphMatrix(int vertices) : V(vertices), matrix(vertices, vector<int>(vertices, 0)) {}
    
    void addEdge(int u, int v, int weight = 1, bool directed = false) {
        matrix[u][v] = weight;
        if (!directed) matrix[v][u] = weight;
    }
    
    bool hasEdge(int u, int v) const {
        return matrix[u][v] != 0;
    }
    
    vector<pair<int, int>> getNeighbors(int u) const {
        vector<pair<int, int>> neighbors;
        for (int v = 0; v < V; v++) {
            if (matrix[u][v] != 0) neighbors.push_back({v, matrix[u][v]});
        }
        return neighbors;
    }
};
```

**TypeScript**
```typescript
class GraphMatrix {
    private V: number;
    private matrix: number[][];
    
    constructor(vertices: number) {
        this.V = vertices;
        this.matrix = Array.from({ length: vertices }, () => Array(vertices).fill(0));
    }
    
    addEdge(u: number, v: number, weight: number = 1, directed: boolean = false): void {
        this.matrix[u][v] = weight;
        if (!directed) this.matrix[v][u] = weight;
    }
    
    hasEdge(u: number, v: number): boolean {
        return this.matrix[u][v] !== 0;
    }
    
    getNeighbors(node: number): [number, number][] {
        const neighbors: [number, number][] = [];
        for (let v = 0; v < this.V; v++) {
            if (this.matrix[node][v] !== 0) neighbors.push([v, this.matrix[node][v]]);
        }
        return neighbors;
    }
}
```

**When to use:**
- Dense graphs (E ≈ V²)
- Frequent edge existence queries O(1)
- Edge weight lookups

### 2. Adjacency List

**Python**
```python
from collections import defaultdict

class GraphList:
    def __init__(self):
        self.graph = defaultdict(list)
    
    def add_edge(self, u, v, weight=1):
        self.graph[u].append((v, weight))
        self.graph[v].append((u, weight))
    
    def get_neighbors(self, node):
        return self.graph[node]
```

**C++**
```cpp
#include <vector>

class GraphList {
public:
    int V;
    vector<vector<pair<int, int>>> adj;
    
    GraphList(int vertices) : V(vertices), adj(vertices) {}
    
    void addEdge(int u, int v, int weight = 1, bool directed = false) {
        adj[u].push_back({v, weight});
        if (!directed) adj[v].push_back({u, weight});
    }
    
    vector<pair<int, int>>& getNeighbors(int u) {
        return adj[u];
    }
};
```

**TypeScript**
```typescript
class GraphList {
    private graph: Map<number, [number, number][]>;
    
    constructor() {
        this.graph = new Map();
    }
    
    addEdge(u: number, v: number, weight: number = 1, directed: boolean = false): void {
        if (!this.graph.has(u)) this.graph.set(u, []);
        this.graph.get(u)!.push([v, weight]);
        if (!directed) {
            if (!this.graph.has(v)) this.graph.set(v, []);
            this.graph.get(v)!.push([u, weight]);
        }
    }
    
    getNeighbors(node: number): [number, number][] {
        return this.graph.get(node) || [];
    }
}
```

**When to use:**
- Sparse graphs (E << V²)
- Most real-world graphs
- Memory efficient

### 3. Edge List

**Python**
```python
edges = [(0, 1, 4), (1, 2, 3), (2, 3, 2)]
edges.sort(key=lambda x: x[2])  # Sort by weight
```

**C++**
```cpp
#include <vector>
#include <algorithm>
#include <tuple>

vector<tuple<int, int, int>> edges = {{0, 1, 4}, {1, 2, 3}, {2, 3, 2}};
sort(edges.begin(), edges.end());  // Sort by weight (first element)
```

**TypeScript**
```typescript
const edges: [number, number, number][] = [[0, 1, 4], [1, 2, 3], [2, 3, 2]];
edges.sort((a, b) => a[2] - b[2]);  // Sort by weight
```

### Comparison Table

| Operation | Adj Matrix | Adj List | Edge List |
|-----------|------------|----------|-----------|
| Space | O(V²) | O(V+E) | O(E) |
| Add Edge | O(1) | O(1) | O(1) |
| Remove Edge | O(1) | O(E) | O(E) |
| Check Edge | O(1) | O(V) | O(E) |
| Find Neighbors | O(V) | O(degree) | O(E) |

---

## Traversal Algorithms

### 1. BFS (Breadth-First Search)

**Concept**: Explore all neighbors at current depth before moving deeper. Uses **Queue (FIFO)**.

```mermaid
flowchart TD
    A(("A (Level 0)")) --> B(("B (Level 1)"))
    A --> C(("C (Level 1)"))
    B --> D(("D (Level 2)"))
    B --> E(("E (Level 2)"))
    C --> F(("F (Level 2)"))
```

**BFS order**: A → B → C → D → E → F (explores ALL neighbors before going deeper)

**Key Properties**:
- Finds shortest path in **unweighted** graphs
- Level-by-level exploration
- Uses visited set to avoid cycles

**Python**
```python
from collections import deque

def bfs(graph, start):
    visited = set()
    queue = deque([start])
    visited.add(start)
    result = []
    
    while queue:
        node = queue.popleft()
        result.append(node)
        for neighbor in graph[node]:
            if neighbor not in visited:
                visited.add(neighbor)
                queue.append(neighbor)
    return result

def bfs_shortest_path(graph, start, end):
    if start == end: return [start]
    visited = set([start])
    queue = deque([(start, [start])])
    while queue:
        node, path = queue.popleft()
        for neighbor in graph[node]:
            if neighbor == end: return path + [neighbor]
            if neighbor not in visited:
                visited.add(neighbor)
                queue.append((neighbor, path + [neighbor]))
    return []
```

**C++**
```cpp
#include <vector>
#include <queue>

vector<int> bfs(const vector<vector<pair<int, int>>>& adj, int start) {
    int V = adj.size();
    vector<int> result;
    vector<bool> visited(V, false);
    queue<int> q;
    visited[start] = true;
    q.push(start);
    while (!q.empty()) {
        int node = q.front(); q.pop();
        result.push_back(node);
        for (auto& [neighbor, weight] : adj[node]) {
            if (!visited[neighbor]) {
                visited[neighbor] = true;
                q.push(neighbor);
            }
        }
    }
    return result;
}

vector<int> bfsShortestPath(const vector<vector<pair<int, int>>>& adj, int start, int end) {
    int V = adj.size();
    if (start == end) return {start};
    vector<bool> visited(V, false);
    vector<int> parent(V, -1);
    queue<int> q;
    visited[start] = true;
    q.push(start);
    while (!q.empty()) {
        int node = q.front(); q.pop();
        if (node == end) {
            vector<int> path;
            for (int v = end; v != -1; v = parent[v]) path.push_back(v);
            reverse(path.begin(), path.end());
            return path;
        }
        for (auto& [neighbor, weight] : adj[node]) {
            if (!visited[neighbor]) {
                visited[neighbor] = true;
                parent[neighbor] = node;
                q.push(neighbor);
            }
        }
    }
    return {};
}
```

**TypeScript**
```typescript
function bfs(adj: Map<number, [number, number][]>, start: number): number[] {
    const visited = new Set<number>();
    const queue: number[] = [start];
    const result: number[] = [];
    visited.add(start);
    while (queue.length) {
        const node = queue.shift()!;
        result.push(node);
        for (const [neighbor] of adj.get(node) || []) {
            if (!visited.has(neighbor)) {
                visited.add(neighbor);
                queue.push(neighbor);
            }
        }
    }
    return result;
}

function bfsShortestPath(adj: Map<number, [number, number][]>, start: number, end: number): number[] {
    if (start === end) return [start];
    const visited = new Set([start]);
    const parent = new Map<number, number>();
    const queue: number[] = [start];
    while (queue.length) {
        const node = queue.shift()!;
        if (node === end) {
            const path: number[] = [];
            for (let v: number | undefined = end; v !== undefined; v = parent.get(v)) path.push(v);
            return path.reverse();
        }
        for (const [neighbor] of adj.get(node) || []) {
            if (!visited.has(neighbor)) {
                visited.add(neighbor);
                parent.set(neighbor, node);
                queue.push(neighbor);
            }
        }
    }
    return [];
}
```

**Use Cases**:
- Shortest path in unweighted graph
- Level-order traversal
- Finding connected components
- Bipartite checking
- Social network (degrees of separation)

### 2. DFS (Depth-First Search)

**Concept**: Explore as far as possible along each branch before backtracking. Uses **Stack (LIFO)** or **recursion**.

```mermaid
flowchart TD
    A(("A")) --> B(("B"))
    A --> C(("C"))
    B --> D(("D"))
    B --> E(("E"))
    C --> F(("F"))
```

**DFS order**: A → B → D → E → C → F (goes as DEEP as possible before backtracking)

1. Visit A
2. Go to B (first neighbor)
3. Go to D (B's first neighbor)
4. Backtrack to B, go to E
5. Backtrack to A, go to C
6. Go to F (C's neighbor)

**Python**
```python
def dfs_recursive(graph, node, visited=None):
    if visited is None: visited = set()
    visited.add(node)
    result = [node]
    for neighbor in graph[node]:
        if neighbor not in visited:
            result.extend(dfs_recursive(graph, neighbor, visited))
    return result

def dfs_iterative(graph, start):
    visited = set()
    stack = [start]
    result = []
    while stack:
        node = stack.pop()
        if node not in visited:
            visited.add(node)
            result.append(node)
            for neighbor in reversed(graph[node]):
                if neighbor not in visited:
                    stack.append(neighbor)
    return result
```

**C++**
```cpp
#include <vector>
#include <stack>
#include <algorithm>

void dfsHelper(const vector<vector<pair<int, int>>>& adj, int node, 
               vector<bool>& visited, vector<int>& result) {
    visited[node] = true;
    result.push_back(node);
    for (auto& [neighbor, weight] : adj[node]) {
        if (!visited[neighbor]) dfsHelper(adj, neighbor, visited, result);
    }
}

vector<int> dfsRecursive(const vector<vector<pair<int, int>>>& adj, int start) {
    vector<int> result;
    vector<bool> visited(adj.size(), false);
    dfsHelper(adj, start, visited, result);
    return result;
}

vector<int> dfsIterative(const vector<vector<pair<int, int>>>& adj, int start) {
    int V = adj.size();
    vector<int> result;
    vector<bool> visited(V, false);
    stack<int> stk;
    stk.push(start);
    while (!stk.empty()) {
        int node = stk.top(); stk.pop();
        if (!visited[node]) {
            visited[node] = true;
            result.push_back(node);
            for (auto it = adj[node].rbegin(); it != adj[node].rend(); ++it) {
                if (!visited[it->first]) stk.push(it->first);
            }
        }
    }
    return result;
}
```

**TypeScript**
```typescript
function dfsRecursive(adj: Map<number, number[]>, node: number, visited = new Set<number>()): number[] {
    visited.add(node);
    const result = [node];
    for (const neighbor of adj.get(node) || []) {
        if (!visited.has(neighbor)) result.push(...dfsRecursive(adj, neighbor, visited));
    }
    return result;
}

function dfsIterative(adj: Map<number, number[]>, start: number): number[] {
    const visited = new Set<number>();
    const stack = [start];
    const result: number[] = [];
    while (stack.length) {
        const node = stack.pop()!;
        if (!visited.has(node)) {
            visited.add(node);
            result.push(node);
            const neighbors = adj.get(node) || [];
            for (let i = neighbors.length - 1; i >= 0; i--) {
                if (!visited.has(neighbors[i])) stack.push(neighbors[i]);
            }
        }
    }
    return result;
}
```

### 3. BFS vs DFS

| Aspect | BFS | DFS |
|--------|-----|-----|
| Data Structure | Queue | Stack |
| Space | O(W) width | O(H) height |
| Shortest Path | Yes (unweighted) | No |
| Completeness | Yes (if finite) | May not find |
| Use Case | Shortest path, levels | Topo sort, cycles |

---

## Shortest Path Algorithms

### 1. Dijkstra's Algorithm

**Purpose**: Single-source shortest path for **non-negative weights**

```mermaid
flowchart TD
    A(("A")) -- "4" --- B(("B"))
    A -- "2" --- C(("C"))
    A -- "1" --- D(("D"))
    B -- "5" --- D
    C -- "8" --- D
```

**Step-by-step:**
1. Start at A. dist = [A:0, B:∞, C:∞, D:∞]
2. Visit neighbors of A → B(4), C(2), D(1) — dist = [A:0, B:4, C:2, D:1]
3. Pick minimum unvisited = D(1). Visit neighbors of D → B(1+5=6 > 4, skip), C(1+8=9 > 2, skip)
4. Pick minimum unvisited = C(2) — no better paths found
5. Pick minimum unvisited = B(4)

Final distances: A:0, B:4, C:2, D:1
Shortest path A→B: A→B (cost 4)

**Python**
```python
import heapq

def dijkstra(graph, start, V):
    dist = [float('inf')] * V
    dist[start] = 0
    pq = [(0, start)]
    while pq:
        d, u = heapq.heappop(pq)
        if d > dist[u]: continue
        for v, weight in graph[u]:
            if dist[u] + weight < dist[v]:
                dist[v] = dist[u] + weight
                heapq.heappush(pq, (dist[v], v))
    return dist

def dijkstra_with_path(graph, start, end, V):
    dist = [float('inf')] * V
    dist[start] = 0
    prev = [-1] * V
    pq = [(0, start)]
    while pq:
        d, u = heapq.heappop(pq)
        if u == end: break
        if d > dist[u]: continue
        for v, weight in graph[u]:
            if dist[u] + weight < dist[v]:
                dist[v] = dist[u] + weight
                prev[v] = u
                heapq.heappush(pq, (dist[v], v))
    path = []
    current = end
    while current != -1:
        path.append(current)
        current = prev[current]
    return dist[end], path[::-1]
```

**C++**
```cpp
#include <vector>
#include <queue>
#include <algorithm>
#include <climits>

vector<int> dijkstra(const vector<vector<pair<int, int>>>& adj, int start) {
    int V = adj.size();
    const int INF = numeric_limits<int>::max();
    vector<int> dist(V, INF);
    dist[start] = 0;
    priority_queue<pair<int, int>, vector<pair<int, int>>, greater<>> pq;
    pq.push({0, start});
    while (!pq.empty()) {
        auto [d, u] = pq.top(); pq.pop();
        if (d > dist[u]) continue;
        for (auto& [v, weight] : adj[u]) {
            if (dist[u] + weight < dist[v]) {
                dist[v] = dist[u] + weight;
                pq.push({dist[v], v});
            }
        }
    }
    return dist;
}

pair<int, vector<int>> dijkstraWithPath(const vector<vector<pair<int, int>>>& adj, int start, int end) {
    int V = adj.size();
    const int INF = numeric_limits<int>::max();
    vector<int> dist(V, INF), prev(V, -1);
    dist[start] = 0;
    priority_queue<pair<int, int>, vector<pair<int, int>>, greater<>> pq;
    pq.push({0, start});
    while (!pq.empty()) {
        auto [d, u] = pq.top(); pq.pop();
        if (u == end) break;
        if (d > dist[u]) continue;
        for (auto& [v, weight] : adj[u]) {
            if (dist[u] + weight < dist[v]) {
                dist[v] = dist[u] + weight;
                prev[v] = u;
                pq.push({dist[v], v});
            }
        }
    }
    vector<int> path;
    for (int v = end; v != -1; v = prev[v]) path.push_back(v);
    reverse(path.begin(), path.end());
    return {dist[end], path};
}
```

**TypeScript**
```typescript
function dijkstra(adj: Map<number, [number, number][]>, start: number, V: number): number[] {
    const dist = Array(V).fill(Infinity);
    dist[start] = 0;
    const pq: [number, number][] = [[0, start]];  // [distance, node]
    while (pq.length) {
        const [d, u] = pq.shift()!;
        if (d > dist[u]) continue;
        for (const [v, weight] of adj.get(u) || []) {
            if (dist[u] + weight < dist[v]) {
                dist[v] = dist[u] + weight;
                pq.push([dist[v], v]);
                pq.sort((a, b) => a[0] - b[0]);  // Simple priority queue
            }
        }
    }
    return dist;
}

function dijkstraWithPath(adj: Map<number, [number, number][]>, start: number, end: number, V: number): [number, number[]] {
    const dist = Array(V).fill(Infinity);
    const prev = Array(V).fill(-1);
    dist[start] = 0;
    const pq: [number, number][] = [[0, start]];
    while (pq.length) {
        const [d, u] = pq.shift()!;
        if (u === end) break;
        if (d > dist[u]) continue;
        for (const [v, weight] of adj.get(u) || []) {
            if (dist[u] + weight < dist[v]) {
                dist[v] = dist[u] + weight;
                prev[v] = u;
                pq.push([dist[v], v]);
                pq.sort((a, b) => a[0] - b[0]);
            }
        }
    }
    const path: number[] = [];
    for (let v = end; v !== -1; v = prev[v]) path.push(v);
    return [dist[end], path.reverse()];
}
```

**Time**: O((V + E) log V) with min-heap

### 2. Bellman-Ford Algorithm

**Purpose**: Single-source shortest path, handles **negative weights**

**Python**
```python
def bellman_ford(edges, V, start):
    dist = [float('inf')] * V
    dist[start] = 0
    for _ in range(V - 1):
        for u, v, w in edges:
            if dist[u] != float('inf') and dist[u] + w < dist[v]:
                dist[v] = dist[u] + w
    for u, v, w in edges:
        if dist[u] != float('inf') and dist[u] + w < dist[v]:
            return None  # Negative cycle
    return dist
```

**C++**
```cpp
#include <vector>
#include <climits>
#include <tuple>

vector<int> bellmanFord(const vector<tuple<int, int, int>>& edges, int V, int start) {
    const int INF = numeric_limits<int>::max();
    vector<int> dist(V, INF);
    dist[start] = 0;
    for (int i = 0; i < V - 1; i++) {
        for (auto& [u, v, w] : edges) {
            if (dist[u] != INF && dist[u] + w < dist[v]) dist[v] = dist[u] + w;
        }
    }
    for (auto& [u, v, w] : edges) {
        if (dist[u] != INF && dist[u] + w < dist[v]) return {};  // Negative cycle
    }
    return dist;
}
```

**TypeScript**
```typescript
function bellmanFord(edges: [number, number, number][], V: number, start: number): number[] | null {
    const dist = Array(V).fill(Infinity);
    dist[start] = 0;
    for (let i = 0; i < V - 1; i++) {
        for (const [u, v, w] of edges) {
            if (dist[u] !== Infinity && dist[u] + w < dist[v]) dist[v] = dist[u] + w;
        }
    }
    for (const [u, v, w] of edges) {
        if (dist[u] !== Infinity && dist[u] + w < dist[v]) return null;  // Negative cycle
    }
    return dist;
}
```

**Time**: O(V * E)

### 3. Floyd-Warshall Algorithm

**Purpose**: **All-pairs** shortest path

**Python**
```python
def floyd_warshall(graph, V):
    dist = [row[:] for row in graph]
    for i in range(V):
        for j in range(V):
            if i != j and dist[i][j] == 0:
                dist[i][j] = float('inf')
    for k in range(V):
        for i in range(V):
            for j in range(V):
                if dist[i][k] + dist[k][j] < dist[i][j]:
                    dist[i][j] = dist[i][k] + dist[k][j]
    return dist
```

**C++**
```cpp
#include <vector>
#include <climits>

vector<vector<int>> floydWarshall(vector<vector<int>>& graph, int V) {
    vector<vector<int>> dist = graph;
    const int INF = numeric_limits<int>::max() / 2;
    for (int i = 0; i < V; i++)
        for (int j = 0; j < V; j++)
            if (i != j && dist[i][j] == 0) dist[i][j] = INF;
    for (int k = 0; k < V; k++)
        for (int i = 0; i < V; i++)
            for (int j = 0; j < V; j++)
                if (dist[i][k] + dist[k][j] < dist[i][j])
                    dist[i][j] = dist[i][k] + dist[k][j];
    return dist;
}
```

**TypeScript**
```typescript
function floydWarshall(graph: number[][], V: number): number[][] {
    const dist = graph.map(row => [...row]);
    for (let i = 0; i < V; i++)
        for (let j = 0; j < V; j++)
            if (i !== j && dist[i][j] === 0) dist[i][j] = Infinity;
    for (let k = 0; k < V; k++)
        for (let i = 0; i < V; i++)
            for (let j = 0; j < V; j++)
                if (dist[i][k] + dist[k][j] < dist[i][j])
                    dist[i][j] = dist[i][k] + dist[k][j];
    return dist;
}
```

**Time**: O(V³)

### Comparison

| Algorithm | Source | Negative Weights | Negative Cycle | Time |
|-----------|--------|------------------|----------------|------|
| Dijkstra | Single | No | No | O((V+E)logV) |
| Bellman-Ford | Single | Yes | Detects | O(VE) |
| Floyd-Warshall | All-pairs | Yes | Detects | O(V³) |

---

## Minimum Spanning Tree

### What is MST?
A subset of edges that connects all vertices with minimum total weight, without cycles.

### 1. Prim's Algorithm

**Python**
```python
import heapq

def prim(graph, V):
    visited = [False] * V
    mst_weight = 0
    mst_edges = []
    pq = [(0, 0, -1)]
    while pq and len(mst_edges) < V:
        w, u, parent = heapq.heappop(pq)
        if visited[u]: continue
        visited[u] = True
        mst_weight += w
        if parent != -1: mst_edges.append((parent, u, w))
        for weight, v in graph[u]:
            if not visited[v]: heapq.heappush(pq, (weight, v, u))
    return mst_weight, mst_edges
```

**C++**
```cpp
#include <vector>
#include <queue>
#include <tuple>

pair<int, vector<tuple<int, int, int>>> primMST(const vector<vector<pair<int, int>>>& adj) {
    int V = adj.size();
    vector<bool> visited(V, false);
    int mstWeight = 0;
    vector<tuple<int, int, int>> mstEdges;
    priority_queue<tuple<int, int, int>, vector<tuple<int, int, int>>, greater<>> pq;
    pq.push({0, 0, -1});
    while (!pq.empty() && mstEdges.size() < V - 1) {
        auto [w, u, parent] = pq.top(); pq.pop();
        if (visited[u]) continue;
        visited[u] = true;
        mstWeight += w;
        if (parent != -1) mstEdges.push_back({parent, u, w});
        for (auto& [v, weight] : adj[u]) {
            if (!visited[v]) pq.push({weight, v, u});
        }
    }
    return {mstWeight, mstEdges};
}
```

**TypeScript**
```typescript
function prim(adj: Map<number, [number, number][]>, V: number): [number, [number, number, number][]] {
    const visited = Array(V).fill(false);
    let mstWeight = 0;
    const mstEdges: [number, number, number][] = [];
    const pq: [number, number, number][] = [[0, 0, -1]];  // [weight, vertex, parent]
    while (pq.length && mstEdges.length < V - 1) {
        const [w, u, parent] = pq.shift()!;
        if (visited[u]) continue;
        visited[u] = true;
        mstWeight += w;
        if (parent !== -1) mstEdges.push([parent, u, w]);
        for (const [v, weight] of adj.get(u) || []) {
            if (!visited[v]) {
                pq.push([weight, v, u]);
                pq.sort((a, b) => a[0] - b[0]);
            }
        }
    }
    return [mstWeight, mstEdges];
}
```

### 2. Kruskal's Algorithm

**Python**
```python
class UnionFind:
    def __init__(self, n):
        self.parent = list(range(n))
        self.rank = [0] * n
    
    def find(self, x):
        if self.parent[x] != x:
            self.parent[x] = self.find(self.parent[x])
        return self.parent[x]
    
    def union(self, x, y):
        px, py = self.find(x), self.find(y)
        if px == py: return False
        if self.rank[px] < self.rank[py]: px, py = py, px
        self.parent[py] = px
        if self.rank[px] == self.rank[py]: self.rank[px] += 1
        return True

def kruskal(edges, V):
    edges.sort()
    uf = UnionFind(V)
    mst_weight = 0
    mst_edges = []
    for w, u, v in edges:
        if uf.union(u, v):
            mst_weight += w
            mst_edges.append((u, v, w))
            if len(mst_edges) == V - 1: break
    return mst_weight, mst_edges
```

**C++**
```cpp
#include <vector>
#include <algorithm>
#include <numeric>
#include <tuple>

class UnionFind {
public:
    vector<int> parent, rank;
    UnionFind(int n) : parent(n), rank(n, 0) {
        iota(parent.begin(), parent.end(), 0);
    }
    int find(int x) {
        if (parent[x] != x) parent[x] = find(parent[x]);
        return parent[x];
    }
    bool unite(int x, int y) {
        int px = find(x), py = find(y);
        if (px == py) return false;
        if (rank[px] < rank[py]) swap(px, py);
        parent[py] = px;
        if (rank[px] == rank[py]) rank[px]++;
        return true;
    }
};

pair<int, vector<tuple<int, int, int>>> kruskalMST(vector<tuple<int, int, int>>& edges, int V) {
    sort(edges.begin(), edges.end());
    UnionFind uf(V);
    int mstWeight = 0;
    vector<tuple<int, int, int>> mstEdges;
    for (auto& [w, u, v] : edges) {
        if (uf.unite(u, v)) {
            mstWeight += w;
            mstEdges.push_back({u, v, w});
            if (mstEdges.size() == V - 1) break;
        }
    }
    return {mstWeight, mstEdges};
}
```

**TypeScript**
```typescript
class UnionFind {
    private parent: number[];
    private rank: number[];
    
    constructor(n: number) {
        this.parent = Array.from({ length: n }, (_, i) => i);
        this.rank = Array(n).fill(0);
    }
    
    find(x: number): number {
        if (this.parent[x] !== x) this.parent[x] = this.find(this.parent[x]);
        return this.parent[x];
    }
    
    union(x: number, y: number): boolean {
        let px = this.find(x), py = this.find(y);
        if (px === py) return false;
        if (this.rank[px] < this.rank[py]) [px, py] = [py, px];
        this.parent[py] = px;
        if (this.rank[px] === this.rank[py]) this.rank[px]++;
        return true;
    }
}

function kruskal(edges: [number, number, number][], V: number): [number, [number, number, number][]] {
    edges.sort((a, b) => a[0] - b[0]);
    const uf = new UnionFind(V);
    let mstWeight = 0;
    const mstEdges: [number, number, number][] = [];
    for (const [w, u, v] of edges) {
        if (uf.union(u, v)) {
            mstWeight += w;
            mstEdges.push([u, v, w]);
            if (mstEdges.length === V - 1) break;
        }
    }
    return [mstWeight, mstEdges];
}
```

### Prim vs Kruskal

| Aspect | Prim | Kruskal |
|--------|------|---------|
| Approach | Vertex-based | Edge-based |
| Data Structure | Priority Queue | Union-Find |
| Best For | Dense graphs | Sparse graphs |
| Time | O(E log V) | O(E log E) |

---

## Topological Sort

**Definition**: Linear ordering of vertices in a DAG such that for every edge (u, v), u comes before v.

### 1. DFS-Based Topological Sort

**Python**
```python
def topo_sort_dfs(graph, V):
    visited = [False] * V
    stack = []
    def dfs(node):
        visited[node] = True
        for neighbor, _ in graph[node]:
            if not visited[neighbor]: dfs(neighbor)
        stack.append(node)
    for i in range(V):
        if not visited[i]: dfs(i)
    return stack[::-1]
```

**C++**
```cpp
#include <vector>
#include <algorithm>
#include <functional>

vector<int> topoSortDFS(const vector<vector<pair<int, int>>>& adj) {
    int V = adj.size();
    vector<bool> visited(V, false);
    vector<int> stack;
    function<void(int)> dfs = [&](int node) {
        visited[node] = true;
        for (auto& [neighbor, _] : adj[node])
            if (!visited[neighbor]) dfs(neighbor);
        stack.push_back(node);
    };
    for (int i = 0; i < V; i++)
        if (!visited[i]) dfs(i);
    reverse(stack.begin(), stack.end());
    return stack;
}
```

**TypeScript**
```typescript
function topoSortDFS(adj: Map<number, number[]>): number[] {
    const visited = new Set<number>();
    const stack: number[] = [];
    const dfs = (node: number) => {
        visited.add(node);
        for (const neighbor of adj.get(node) || [])
            if (!visited.has(neighbor)) dfs(neighbor);
        stack.push(node);
    };
    for (const node of adj.keys())
        if (!visited.has(node)) dfs(node);
    return stack.reverse();
}
```

### 2. Kahn's Algorithm (BFS-Based)

**Python**
```python
from collections import deque

def topo_sort_kahn(graph, V):
    in_degree = [0] * V
    for u in graph:
        for v, _ in graph[u]: in_degree[v] += 1
    queue = deque([i for i in range(V) if in_degree[i] == 0])
    result = []
    while queue:
        node = queue.popleft()
        result.append(node)
        for neighbor, _ in graph[node]:
            in_degree[neighbor] -= 1
            if in_degree[neighbor] == 0: queue.append(neighbor)
    return result if len(result) == V else []  # Empty if cycle
```

**C++**
```cpp
#include <vector>
#include <queue>

vector<int> topoSortKahn(const vector<vector<pair<int, int>>>& adj) {
    int V = adj.size();
    vector<int> inDegree(V, 0);
    for (int u = 0; u < V; u++)
        for (auto& [v, _] : adj[u]) inDegree[v]++;
    queue<int> q;
    for (int i = 0; i < V; i++)
        if (inDegree[i] == 0) q.push(i);
    vector<int> result;
    while (!q.empty()) {
        int node = q.front(); q.pop();
        result.push_back(node);
        for (auto& [neighbor, _] : adj[node])
            if (--inDegree[neighbor] == 0) q.push(neighbor);
    }
    return result.size() == V ? result : vector<int>{};
}
```

**TypeScript**
```typescript
function topoSortKahn(adj: Map<number, number[]>, V: number): number[] {
    const inDegree = Array(V).fill(0);
    for (const [, neighbors] of adj)
        for (const v of neighbors) inDegree[v]++;
    const queue: number[] = [];
    for (let i = 0; i < V; i++)
        if (inDegree[i] === 0) queue.push(i);
    const result: number[] = [];
    while (queue.length) {
        const node = queue.shift()!;
        result.push(node);
        for (const neighbor of adj.get(node) || [])
            if (--inDegree[neighbor] === 0) queue.push(neighbor);
    }
    return result.length === V ? result : [];
}
```

---

## Union-Find (Disjoint Set)

**Purpose**: Track elements partitioned into disjoint sets.

**Python**
```python
class UnionFind:
    def __init__(self, n):
        self.parent = list(range(n))
        self.rank = [0] * n
        self.components = n
    
    def find(self, x):
        if self.parent[x] != x:
            self.parent[x] = self.find(self.parent[x])
        return self.parent[x]
    
    def union(self, x, y):
        px, py = self.find(x), self.find(y)
        if px == py: return False
        if self.rank[px] < self.rank[py]: px, py = py, px
        self.parent[py] = px
        if self.rank[px] == self.rank[py]: self.rank[px] += 1
        self.components -= 1
        return True
    
    def connected(self, x, y):
        return self.find(x) == self.find(y)
```

**C++**
```cpp
#include <vector>
#include <numeric>

class UnionFind {
public:
    vector<int> parent, rank;
    int components;
    UnionFind(int n) : parent(n), rank(n, 0), components(n) {
        iota(parent.begin(), parent.end(), 0);
    }
    int find(int x) {
        if (parent[x] != x) parent[x] = find(parent[x]);
        return parent[x];
    }
    bool unite(int x, int y) {
        int px = find(x), py = find(y);
        if (px == py) return false;
        if (rank[px] < rank[py]) swap(px, py);
        parent[py] = px;
        if (rank[px] == rank[py]) rank[px]++;
        components--;
        return true;
    }
    bool connected(int x, int y) { return find(x) == find(y); }
};
```

**TypeScript**
```typescript
class UnionFind {
    private parent: number[];
    private rank: number[];
    public components: number;
    
    constructor(n: number) {
        this.parent = Array.from({ length: n }, (_, i) => i);
        this.rank = Array(n).fill(0);
        this.components = n;
    }
    
    find(x: number): number {
        if (this.parent[x] !== x) this.parent[x] = this.find(this.parent[x]);
        return this.parent[x];
    }
    
    union(x: number, y: number): boolean {
        let px = this.find(x), py = this.find(y);
        if (px === py) return false;
        if (this.rank[px] < this.rank[py]) [px, py] = [py, px];
        this.parent[py] = px;
        if (this.rank[px] === this.rank[py]) this.rank[px]++;
        this.components--;
        return true;
    }
    
    connected(x: number, y: number): boolean {
        return this.find(x) === this.find(y);
    }
}
```

**Time**: Nearly O(1) amortized - O(α(n)) where α is inverse Ackermann

---

## Common Patterns & Problems

### Pattern 1: Island Counting (Connected Components)

**Python**
```python
def count_islands(grid):
    if not grid: return 0
    rows, cols = len(grid), len(grid[0])
    count = 0
    def dfs(r, c):
        if r < 0 or r >= rows or c < 0 or c >= cols or grid[r][c] == '0': return
        grid[r][c] = '0'
        dfs(r + 1, c); dfs(r - 1, c); dfs(r, c + 1); dfs(r, c - 1)
    for r in range(rows):
        for c in range(cols):
            if grid[r][c] == '1':
                count += 1
                dfs(r, c)
    return count
```

**C++**
```cpp
#include <vector>

void dfs(vector<vector<char>>& grid, int r, int c) {
    if (r < 0 || r >= grid.size() || c < 0 || c >= grid[0].size() || grid[r][c] == '0') return;
    grid[r][c] = '0';
    dfs(grid, r + 1, c); dfs(grid, r - 1, c); dfs(grid, r, c + 1); dfs(grid, r, c - 1);
}

int countIslands(vector<vector<char>>& grid) {
    if (grid.empty()) return 0;
    int count = 0;
    for (int r = 0; r < grid.size(); r++)
        for (int c = 0; c < grid[0].size(); c++)
            if (grid[r][c] == '1') { count++; dfs(grid, r, c); }
    return count;
}
```

**TypeScript**
```typescript
function countIslands(grid: string[][]): number {
    if (!grid.length) return 0;
    const rows = grid.length, cols = grid[0].length;
    let count = 0;
    const dfs = (r: number, c: number) => {
        if (r < 0 || r >= rows || c < 0 || c >= cols || grid[r][c] === '0') return;
        grid[r][c] = '0';
        dfs(r + 1, c); dfs(r - 1, c); dfs(r, c + 1); dfs(r, c - 1);
    };
    for (let r = 0; r < rows; r++)
        for (let c = 0; c < cols; c++)
            if (grid[r][c] === '1') { count++; dfs(r, c); }
    return count;
}
```

### Pattern 2: Cycle Detection

**Python**
```python
def has_cycle_undirected(graph, V):
    visited = [False] * V
    def dfs(node, parent):
        visited[node] = True
        for neighbor, _ in graph[node]:
            if not visited[neighbor]:
                if dfs(neighbor, node): return True
            elif neighbor != parent: return True
        return False
    for i in range(V):
        if not visited[i] and dfs(i, -1): return True
    return False

def has_cycle_directed(graph, V):
    visited = [False] * V
    rec_stack = [False] * V
    def dfs(node):
        visited[node] = True
        rec_stack[node] = True
        for neighbor, _ in graph[node]:
            if not visited[neighbor]:
                if dfs(neighbor): return True
            elif rec_stack[neighbor]: return True
        rec_stack[node] = False
        return False
    for i in range(V):
        if not visited[i] and dfs(i): return True
    return False
```

**C++**
```cpp
#include <vector>
#include <functional>

bool hasCycleUndirected(const vector<vector<pair<int, int>>>& adj) {
    int V = adj.size();
    vector<bool> visited(V, false);
    function<bool(int, int)> dfs = [&](int node, int parent) -> bool {
        visited[node] = true;
        for (auto& [neighbor, _] : adj[node]) {
            if (!visited[neighbor]) { if (dfs(neighbor, node)) return true; }
            else if (neighbor != parent) return true;
        }
        return false;
    };
    for (int i = 0; i < V; i++)
        if (!visited[i] && dfs(i, -1)) return true;
    return false;
}

bool hasCycleDirected(const vector<vector<pair<int, int>>>& adj) {
    int V = adj.size();
    vector<bool> visited(V, false), recStack(V, false);
    function<bool(int)> dfs = [&](int node) -> bool {
        visited[node] = true;
        recStack[node] = true;
        for (auto& [neighbor, _] : adj[node]) {
            if (!visited[neighbor]) { if (dfs(neighbor)) return true; }
            else if (recStack[neighbor]) return true;
        }
        recStack[node] = false;
        return false;
    };
    for (int i = 0; i < V; i++)
        if (!visited[i] && dfs(i)) return true;
    return false;
}
```

**TypeScript**
```typescript
function hasCycleUndirected(adj: Map<number, number[]>, V: number): boolean {
    const visited = new Set<number>();
    const dfs = (node: number, parent: number): boolean => {
        visited.add(node);
        for (const neighbor of adj.get(node) || []) {
            if (!visited.has(neighbor)) { if (dfs(neighbor, node)) return true; }
            else if (neighbor !== parent) return true;
        }
        return false;
    };
    for (let i = 0; i < V; i++)
        if (!visited.has(i) && dfs(i, -1)) return true;
    return false;
}

function hasCycleDirected(adj: Map<number, number[]>, V: number): boolean {
    const visited = new Set<number>();
    const recStack = new Set<number>();
    const dfs = (node: number): boolean => {
        visited.add(node);
        recStack.add(node);
        for (const neighbor of adj.get(node) || []) {
            if (!visited.has(neighbor)) { if (dfs(neighbor)) return true; }
            else if (recStack.has(neighbor)) return true;
        }
        recStack.delete(node);
        return false;
    };
    for (let i = 0; i < V; i++)
        if (!visited.has(i) && dfs(i)) return true;
    return false;
}
```

### Pattern 3: Bipartite Check (2-Coloring)

**Python**
```python
def is_bipartite(graph, V):
    color = [-1] * V
    def bfs(start):
        queue = deque([start])
        color[start] = 0
        while queue:
            node = queue.popleft()
            for neighbor, _ in graph[node]:
                if color[neighbor] == -1:
                    color[neighbor] = 1 - color[node]
                    queue.append(neighbor)
                elif color[neighbor] == color[node]: return False
        return True
    for i in range(V):
        if color[i] == -1 and not bfs(i): return False
    return True
```

**C++**
```cpp
#include <vector>
#include <queue>

bool isBipartite(const vector<vector<pair<int, int>>>& adj) {
    int V = adj.size();
    vector<int> color(V, -1);
    auto bfs = [&](int start) -> bool {
        queue<int> q;
        q.push(start);
        color[start] = 0;
        while (!q.empty()) {
            int node = q.front(); q.pop();
            for (auto& [neighbor, _] : adj[node]) {
                if (color[neighbor] == -1) {
                    color[neighbor] = 1 - color[node];
                    q.push(neighbor);
                } else if (color[neighbor] == color[node]) return false;
            }
        }
        return true;
    };
    for (int i = 0; i < V; i++)
        if (color[i] == -1 && !bfs(i)) return false;
    return true;
}
```

**TypeScript**
```typescript
function isBipartite(adj: Map<number, number[]>, V: number): boolean {
    const color = Array(V).fill(-1);
    const bfs = (start: number): boolean => {
        const queue = [start];
        color[start] = 0;
        while (queue.length) {
            const node = queue.shift()!;
            for (const neighbor of adj.get(node) || []) {
                if (color[neighbor] === -1) {
                    color[neighbor] = 1 - color[node];
                    queue.push(neighbor);
                } else if (color[neighbor] === color[node]) return false;
            }
        }
        return true;
    };
    for (let i = 0; i < V; i++)
        if (color[i] === -1 && !bfs(i)) return false;
    return true;
}
```

---

## Time & Space Complexity

| Algorithm | Time | Space |
|-----------|------|-------|
| BFS/DFS | O(V + E) | O(V) |
| Dijkstra | O((V+E)logV) | O(V+E) |
| Bellman-Ford | O(VE) | O(V) |
| Floyd-Warshall | O(V³) | O(V²) |
| Prim | O(E log V) | O(V + E) |
| Kruskal | O(E log E) | O(V) |
| Union-Find | O(α(n)) | O(V) |

---

## Quick Reference

### When to use what?
- **BFS**: Shortest path (unweighted), level order, bipartite
- **DFS**: Cycles, topo sort, connected components, path finding
- **Dijkstra**: Shortest path (weighted, no negative)
- **Bellman-Ford**: Shortest path with negative weights
- **Floyd-Warshall**: All-pairs shortest path
- **Prim/Kruskal**: Minimum spanning tree
- **Union-Find**: Dynamic connectivity, cycle detection

### Common Mistakes
1. Forgetting to mark nodes as visited (infinite loop)
2. Not handling disconnected components
3. Using Dijkstra with negative weights
4. Confusing directed vs undirected edge addition

### Problems by Difficulty

**Easy**: Number of Islands, Flood Fill, Find if Path Exists

**Medium**: Course Schedule, Clone Graph, Number of Provinces, Rotting Oranges, Network Delay Time

**Hard**: Word Ladder, Alien Dictionary, Critical Connections, Making A Large Island

---

## Implementations

Full implementations available in:
- **Python**: `graph_implementations.py`
- **C++**: `graph_implementations.cpp`
- **TypeScript**: `graph_implementations.ts`

### Running Python
```bash
python3 graph_implementations.py
```

### Running C++
```bash
g++ -std=c++17 -o graph graph_implementations.cpp
./graph
```
Note: The C++ file already includes all necessary headers (`<iostream>`, `<vector>`, `<queue>`, `<stack>`, `<algorithm>`, `<climits>`, `<functional>`, `<numeric>`, `<tuple>`).

### Running TypeScript
```bash
npx ts-node graph_implementations.ts
# Or compile first:
tsc graph_implementations.ts
node graph_implementations.js
```

---

*Last Updated: July 2026*
