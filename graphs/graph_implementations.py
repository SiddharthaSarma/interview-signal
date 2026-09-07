"""
Graph Algorithms - Complete Implementations for Interview Prep
Run individual functions to test: python -c "from graph_implementations import *; print(bfs_example())"
"""

from collections import defaultdict, deque
import heapq
from typing import List, Tuple, Dict, Set, Optional


# ============================================================
# GRAPH REPRESENTATIONS
# ============================================================

class GraphAdjList:
    """Standard adjacency list representation"""
    
    def __init__(self, directed=False):
        self.graph = defaultdict(list)
        self.directed = directed
    
    def add_edge(self, u, v, weight=1):
        self.graph[u].append((v, weight))
        if not self.directed:
            self.graph[v].append((u, weight))
    
    def get_neighbors(self, u):
        return self.graph[u]
    
    def __repr__(self):
        return dict(self.graph)


class GraphAdjMatrix:
    """Adjacency matrix representation"""
    
    def __init__(self, vertices):
        self.V = vertices
        self.matrix = [[0] * vertices for _ in range(vertices)]
    
    def add_edge(self, u, v, weight=1, directed=False):
        self.matrix[u][v] = weight
        if not directed:
            self.matrix[v][u] = weight
    
    def has_edge(self, u, v):
        return self.matrix[u][v] != 0
    
    def get_neighbors(self, u):
        return [(v, self.matrix[u][v]) for v in range(self.V) if self.matrix[u][v] != 0]


# ============================================================
# GRAPH TRAVERSAL
# ============================================================

def bfs(graph: Dict, start) -> List:
    """BFS traversal - returns visited nodes in order"""
    visited = set()
    queue = deque([start])
    visited.add(start)
    result = []
    
    while queue:
        node = queue.popleft()
        result.append(node)
        
        for neighbor, _ in graph[node]:
            if neighbor not in visited:
                visited.add(neighbor)
                queue.append(neighbor)
    
    return result


def bfs_shortest_path(graph: Dict, start, end) -> List:
    """Find shortest path in unweighted graph"""
    if start == end:
        return [start]
    
    visited = set([start])
    queue = deque([(start, [start])])
    
    while queue:
        node, path = queue.popleft()
        
        for neighbor, _ in graph[node]:
            if neighbor == end:
                return path + [neighbor]
            
            if neighbor not in visited:
                visited.add(neighbor)
                queue.append((neighbor, path + [neighbor]))
    
    return []  # No path found


def dfs_recursive(graph: Dict, node, visited=None) -> List:
    """DFS traversal - recursive approach"""
    if visited is None:
        visited = set()
    
    visited.add(node)
    result = [node]
    
    for neighbor, _ in graph[node]:
        if neighbor not in visited:
            result.extend(dfs_recursive(graph, neighbor, visited))
    
    return result


def dfs_iterative(graph: Dict, start) -> List:
    """DFS traversal - iterative approach"""
    visited = set()
    stack = [start]
    result = []
    
    while stack:
        node = stack.pop()
        
        if node not in visited:
            visited.add(node)
            result.append(node)
            
            for neighbor, _ in reversed(graph[node]):
                if neighbor not in visited:
                    stack.append(neighbor)
    
    return result


# ============================================================
# SHORTEST PATH ALGORITHMS
# ============================================================

def dijkstra(graph: Dict, start: int, V: int) -> List[int]:
    """
    Dijkstra's algorithm - single source shortest path
    Only works with non-negative weights
    """
    dist = [float('inf')] * V
    dist[start] = 0
    pq = [(0, start)]  # (distance, node)
    
    while pq:
        d, u = heapq.heappop(pq)
        
        if d > dist[u]:
            continue
        
        for v, weight in graph[u]:
            if dist[u] + weight < dist[v]:
                dist[v] = dist[u] + weight
                heapq.heappush(pq, (dist[v], v))
    
    return dist


def dijkstra_with_path(graph: Dict, start: int, end: int, V: int) -> Tuple[int, List]:
    """Dijkstra with path reconstruction"""
    dist = [float('inf')] * V
    dist[start] = 0
    prev = [-1] * V
    pq = [(0, start)]
    
    while pq:
        d, u = heapq.heappop(pq)
        
        if u == end:
            break
        
        if d > dist[u]:
            continue
        
        for v, weight in graph[u]:
            if dist[u] + weight < dist[v]:
                dist[v] = dist[u] + weight
                prev[v] = u
                heapq.heappush(pq, (dist[v], v))
    
    # Reconstruct path
    path = []
    current = end
    while current != -1:
        path.append(current)
        current = prev[current]
    
    return dist[end], path[::-1]


def bellman_ford(edges: List[Tuple], V: int, start: int) -> Optional[List[int]]:
    """
    Bellman-Ford - handles negative weights
    Returns None if negative cycle detected
    """
    dist = [float('inf')] * V
    dist[start] = 0
    
    # Relax V-1 times
    for _ in range(V - 1):
        for u, v, w in edges:
            if dist[u] != float('inf') and dist[u] + w < dist[v]:
                dist[v] = dist[u] + w
    
    # Check for negative cycle
    for u, v, w in edges:
        if dist[u] != float('inf') and dist[u] + w < dist[v]:
            return None  # Negative cycle detected
    
    return dist


def floyd_warshall(graph: List[List[int]], V: int) -> List[List[int]]:
    """
    Floyd-Warshall - all pairs shortest path
    """
    dist = [row[:] for row in graph]
    
    # Initialize
    for i in range(V):
        for j in range(V):
            if i != j and dist[i][j] == 0:
                dist[i][j] = float('inf')
    
    # Try all intermediate vertices
    for k in range(V):
        for i in range(V):
            for j in range(V):
                if dist[i][k] + dist[k][j] < dist[i][j]:
                    dist[i][j] = dist[i][k] + dist[k][j]
    
    return dist


# ============================================================
# MINIMUM SPANNING TREE
# ============================================================

def prim_mst(graph: Dict, V: int) -> Tuple[int, List]:
    """
    Prim's algorithm for MST
    Returns (total_weight, list_of_edges)
    """
    visited = [False] * V
    mst_weight = 0
    mst_edges = []
    pq = [(0, 0, -1)]  # (weight, vertex, parent)
    
    while pq and len(mst_edges) < V - 1:
        w, u, parent = heapq.heappop(pq)
        
        if visited[u]:
            continue
        
        visited[u] = True
        mst_weight += w
        if parent != -1:
            mst_edges.append((parent, u, w))
        
        for v, weight in graph[u]:
            if not visited[v]:
                heapq.heappush(pq, (weight, v, u))
    
    return mst_weight, mst_edges


class UnionFind:
    """Union-Find with path compression and union by rank"""
    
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
        if px == py:
            return False
        
        if self.rank[px] < self.rank[py]:
            px, py = py, px
        self.parent[py] = px
        if self.rank[px] == self.rank[py]:
            self.rank[px] += 1
        
        self.components -= 1
        return True
    
    def connected(self, x, y):
        return self.find(x) == self.find(y)


def kruskal_mst(edges: List[Tuple], V: int) -> Tuple[int, List]:
    """
    Kruskal's algorithm for MST
    edges format: [(weight, u, v), ...]
    """
    edges.sort()
    uf = UnionFind(V)
    mst_weight = 0
    mst_edges = []
    
    for w, u, v in edges:
        if uf.union(u, v):
            mst_weight += w
            mst_edges.append((u, v, w))
            if len(mst_edges) == V - 1:
                break
    
    return mst_weight, mst_edges


# ============================================================
# TOPOLOGICAL SORT
# ============================================================

def topo_sort_dfs(graph: Dict, V: int) -> List[int]:
    """Topological sort using DFS"""
    visited = [False] * V
    stack = []
    
    def dfs(node):
        visited[node] = True
        for neighbor, _ in graph[node]:
            if not visited[neighbor]:
                dfs(neighbor)
        stack.append(node)
    
    for i in range(V):
        if not visited[i]:
            dfs(i)
    
    return stack[::-1]


def topo_sort_kahn(graph: Dict, V: int) -> List[int]:
    """Topological sort using Kahn's algorithm (BFS)"""
    in_degree = [0] * V
    for u in graph:
        for v, _ in graph[u]:
            in_degree[v] += 1
    
    queue = deque([i for i in range(V) if in_degree[i] == 0])
    result = []
    
    while queue:
        node = queue.popleft()
        result.append(node)
        
        for neighbor, _ in graph[node]:
            in_degree[neighbor] -= 1
            if in_degree[neighbor] == 0:
                queue.append(neighbor)
    
    if len(result) != V:
        return []  # Cycle detected
    
    return result


# ============================================================
# CYCLE DETECTION
# ============================================================

def has_cycle_undirected(graph: Dict, V: int) -> bool:
    """Detect cycle in undirected graph using DFS"""
    visited = [False] * V
    
    def dfs(node, parent):
        visited[node] = True
        for neighbor, _ in graph[node]:
            if not visited[neighbor]:
                if dfs(neighbor, node):
                    return True
            elif neighbor != parent:
                return True
        return False
    
    for i in range(V):
        if not visited[i]:
            if dfs(i, -1):
                return True
    return False


def has_cycle_directed(graph: Dict, V: int) -> bool:
    """Detect cycle in directed graph using DFS with recursion stack"""
    visited = [False] * V
    rec_stack = [False] * V
    
    def dfs(node):
        visited[node] = True
        rec_stack[node] = True
        
        for neighbor, _ in graph[node]:
            if not visited[neighbor]:
                if dfs(neighbor):
                    return True
            elif rec_stack[neighbor]:
                return True
        
        rec_stack[node] = False
        return False
    
    for i in range(V):
        if not visited[i]:
            if dfs(i):
                return True
    return False


# ============================================================
# CONNECTED COMPONENTS & BIPARTITE
# ============================================================

def count_connected_components(graph: Dict, n: int) -> int:
    """Count number of connected components"""
    visited = [False] * n
    count = 0
    
    def dfs(node):
        visited[node] = True
        for neighbor, _ in graph[node]:
            if not visited[neighbor]:
                dfs(neighbor)
    
    for i in range(n):
        if not visited[i]:
            count += 1
            dfs(i)
    
    return count


def is_bipartite(graph: Dict, V: int) -> bool:
    """Check if graph is bipartite using BFS 2-coloring"""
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
                elif color[neighbor] == color[node]:
                    return False
        return True
    
    for i in range(V):
        if color[i] == -1:
            if not bfs(i):
                return False
    return True


# ============================================================
# EXAMPLE USAGE & TESTS
# ============================================================

def example_graph():
    """Create example graph for testing"""
    g = GraphAdjList()
    edges = [
        (0, 1, 4), (0, 2, 1), (1, 3, 1), (2, 1, 2),
        (2, 3, 5), (3, 4, 3)
    ]
    for u, v, w in edges:
        g.add_edge(u, v, w)
    return g.graph


def run_examples():
    """Run example demonstrations"""
    graph = example_graph()
    
    print("=" * 50)
    print("GRAPH TRAVERSAL")
    print("=" * 50)
    
    print(f"\nBFS from node 0: {bfs(graph, 0)}")
    print(f"DFS from node 0 (recursive): {dfs_recursive(graph, 0)}")
    print(f"DFS from node 0 (iterative): {dfs_iterative(graph, 0)}")
    print(f"Shortest path 0->4: {bfs_shortest_path(graph, 0, 4)}")
    
    print("\n" + "=" * 50)
    print("DIJKSTRA'S ALGORITHM")
    print("=" * 50)
    
    distances = dijkstra(graph, 0, 5)
    print(f"\nDistances from node 0: {distances}")
    
    dist, path = dijkstra_with_path(graph, 0, 4, 5)
    print(f"Shortest path 0->4: distance={dist}, path={path}")
    
    print("\n" + "=" * 50)
    print("MINIMUM SPANNING TREE")
    print("=" * 50)
    
    mst_weight, mst_edges = prim_mst(graph, 5)
    print(f"\nPrim's MST weight: {mst_weight}")
    print(f"Prim's MST edges: {mst_edges}")
    
    edges_for_kruskal = [(w, u, v) for u in graph for v, w in graph[u]]
    kruskal_weight, kruskal_edges = kruskal_mst(edges_for_kruskal, 5)
    print(f"Kruskal's MST weight: {kruskal_weight}")
    print(f"Kruskal's MST edges: {kruskal_edges}")
    
    print("\n" + "=" * 50)
    print("TOPOLOGICAL SORT")
    print("=" * 50)
    
    dag = GraphAdjList(directed=True)
    dag_edges = [(5, 0), (5, 2), (4, 0), (4, 1), (2, 3), (3, 1)]
    for u, v in dag_edges:
        dag.add_edge(u, v)
    
    print(f"\nDAG edges: {dag_edges}")
    print(f"Topo sort (DFS): {topo_sort_dfs(dag.graph, 6)}")
    print(f"Topo sort (Kahn): {topo_sort_kahn(dag.graph, 6)}")
    
    print("\n" + "=" * 50)
    print("CYCLE DETECTION")
    print("=" * 50)
    
    print(f"\nUndirected graph has cycle: {has_cycle_undirected(graph, 5)}")
    print(f"Directed DAG has cycle: {has_cycle_directed(dag.graph, 6)}")
    
    # Create directed graph with cycle
    cyclic = GraphAdjList(directed=True)
    cyclic.add_edge(0, 1)
    cyclic.add_edge(1, 2)
    cyclic.add_edge(2, 0)  # Creates cycle
    print(f"Directed cyclic graph has cycle: {has_cycle_directed(cyclic.graph, 3)}")
    
    print("\n" + "=" * 50)
    print("BIPARTITE CHECK")
    print("=" * 50)
    
    bipartite_graph = GraphAdjList()
    bipartite_edges = [(0, 1), (1, 2), (2, 3), (3, 0)]
    for u, v in bipartite_edges:
        bipartite_graph.add_edge(u, v)
    print(f"\nIs bipartite: {is_bipartite(bipartite_graph.graph, 4)}")
    
    non_bipartite = GraphAdjList()
    non_bipartite_edges = [(0, 1), (1, 2), (2, 0)]  # Triangle
    for u, v in non_bipartite_edges:
        non_bipartite.add_edge(u, v)
    print(f"Triangle is bipartite: {is_bipartite(non_bipartite.graph, 3)}")


if __name__ == "__main__":
    run_examples()
