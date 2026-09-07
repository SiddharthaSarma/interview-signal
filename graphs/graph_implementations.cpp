/**
 * Graph Algorithms - Complete C++ Implementations for Interview Prep
 * Compile: g++ -std=c++17 -o graph graph_implementations.cpp
 * Run: ./graph
 */

#include <iostream>
#include <vector>
#include <queue>
#include <stack>
#include <algorithm>
#include <limits>
#include <unordered_map>
#include <unordered_set>
#include <functional>

using namespace std;

// ============================================================
// GRAPH REPRESENTATIONS
// ============================================================

// Adjacency List Representation
class GraphAdjList {
public:
    int V;
    bool directed;
    vector<vector<pair<int, int>>> adj; // adj[u] = {(v, weight), ...}
    
    GraphAdjList(int vertices, bool isDirected = false) 
        : V(vertices), directed(isDirected), adj(vertices) {}
    
    void addEdge(int u, int v, int weight = 1) {
        adj[u].push_back({v, weight});
        if (!directed) {
            adj[v].push_back({u, weight});
        }
    }
    
    vector<pair<int, int>>& getNeighbors(int u) {
        return adj[u];
    }
};

// Adjacency Matrix Representation
class GraphAdjMatrix {
public:
    int V;
    vector<vector<int>> matrix;
    
    GraphAdjMatrix(int vertices) : V(vertices), matrix(vertices, vector<int>(vertices, 0)) {}
    
    void addEdge(int u, int v, int weight = 1, bool directed = false) {
        matrix[u][v] = weight;
        if (!directed) {
            matrix[v][u] = weight;
        }
    }
    
    bool hasEdge(int u, int v) const {
        return matrix[u][v] != 0;
    }
    
    vector<pair<int, int>> getNeighbors(int u) const {
        vector<pair<int, int>> neighbors;
        for (int v = 0; v < V; v++) {
            if (matrix[u][v] != 0) {
                neighbors.push_back({v, matrix[u][v]});
            }
        }
        return neighbors;
    }
};

// ============================================================
// GRAPH TRAVERSAL
// ============================================================

// BFS - returns visited nodes in order
vector<int> bfs(const GraphAdjList& graph, int start) {
    vector<int> result;
    vector<bool> visited(graph.V, false);
    queue<int> q;
    
    visited[start] = true;
    q.push(start);
    
    while (!q.empty()) {
        int node = q.front();
        q.pop();
        result.push_back(node);
        
        for (auto& [neighbor, weight] : graph.adj[node]) {
            if (!visited[neighbor]) {
                visited[neighbor] = true;
                q.push(neighbor);
            }
        }
    }
    
    return result;
}

// BFS shortest path in unweighted graph
vector<int> bfsShortestPath(const GraphAdjList& graph, int start, int end) {
    if (start == end) return {start};
    
    vector<bool> visited(graph.V, false);
    vector<int> parent(graph.V, -1);
    queue<int> q;
    
    visited[start] = true;
    q.push(start);
    
    while (!q.empty()) {
        int node = q.front();
        q.pop();
        
        if (node == end) {
            // Reconstruct path
            vector<int> path;
            for (int v = end; v != -1; v = parent[v]) {
                path.push_back(v);
            }
            reverse(path.begin(), path.end());
            return path;
        }
        
        for (auto& [neighbor, weight] : graph.adj[node]) {
            if (!visited[neighbor]) {
                visited[neighbor] = true;
                parent[neighbor] = node;
                q.push(neighbor);
            }
        }
    }
    
    return {}; // No path found
}

// DFS - recursive
void dfsHelper(const GraphAdjList& graph, int node, vector<bool>& visited, vector<int>& result) {
    visited[node] = true;
    result.push_back(node);
    
    for (auto& [neighbor, weight] : graph.adj[node]) {
        if (!visited[neighbor]) {
            dfsHelper(graph, neighbor, visited, result);
        }
    }
}

vector<int> dfsRecursive(const GraphAdjList& graph, int start) {
    vector<int> result;
    vector<bool> visited(graph.V, false);
    dfsHelper(graph, start, visited, result);
    return result;
}

// DFS - iterative
vector<int> dfsIterative(const GraphAdjList& graph, int start) {
    vector<int> result;
    vector<bool> visited(graph.V, false);
    stack<int> stk;
    
    stk.push(start);
    
    while (!stk.empty()) {
        int node = stk.top();
        stk.pop();
        
        if (!visited[node]) {
            visited[node] = true;
            result.push_back(node);
            
            // Push neighbors in reverse order for same order as recursive
            auto& neighbors = graph.adj[node];
            for (auto it = neighbors.rbegin(); it != neighbors.rend(); ++it) {
                if (!visited[it->first]) {
                    stk.push(it->first);
                }
            }
        }
    }
    
    return result;
}

// ============================================================
// SHORTEST PATH ALGORITHMS
// ============================================================

// Dijkstra's algorithm - single source shortest path (no negative weights)
vector<int> dijkstra(const GraphAdjList& graph, int start) {
    const int INF = numeric_limits<int>::max();
    vector<int> dist(graph.V, INF);
    dist[start] = 0;
    
    // Min-heap: {distance, node}
    priority_queue<pair<int, int>, vector<pair<int, int>>, greater<>> pq;
    pq.push({0, start});
    
    while (!pq.empty()) {
        auto [d, u] = pq.top();
        pq.pop();
        
        if (d > dist[u]) continue;
        
        for (auto& [v, weight] : graph.adj[u]) {
            if (dist[u] + weight < dist[v]) {
                dist[v] = dist[u] + weight;
                pq.push({dist[v], v});
            }
        }
    }
    
    return dist;
}

// Dijkstra with path reconstruction
pair<int, vector<int>> dijkstraWithPath(const GraphAdjList& graph, int start, int end) {
    const int INF = numeric_limits<int>::max();
    vector<int> dist(graph.V, INF);
    vector<int> prev(graph.V, -1);
    dist[start] = 0;
    
    priority_queue<pair<int, int>, vector<pair<int, int>>, greater<>> pq;
    pq.push({0, start});
    
    while (!pq.empty()) {
        auto [d, u] = pq.top();
        pq.pop();
        
        if (u == end) break;
        if (d > dist[u]) continue;
        
        for (auto& [v, weight] : graph.adj[u]) {
            if (dist[u] + weight < dist[v]) {
                dist[v] = dist[u] + weight;
                prev[v] = u;
                pq.push({dist[v], v});
            }
        }
    }
    
    // Reconstruct path
    vector<int> path;
    for (int v = end; v != -1; v = prev[v]) {
        path.push_back(v);
    }
    reverse(path.begin(), path.end());
    
    return {dist[end], path};
}

// Bellman-Ford - handles negative weights
// Returns empty vector if negative cycle detected
vector<int> bellmanFord(const vector<tuple<int, int, int>>& edges, int V, int start) {
    const int INF = numeric_limits<int>::max();
    vector<int> dist(V, INF);
    dist[start] = 0;
    
    // Relax V-1 times
    for (int i = 0; i < V - 1; i++) {
        for (auto& [u, v, w] : edges) {
            if (dist[u] != INF && dist[u] + w < dist[v]) {
                dist[v] = dist[u] + w;
            }
        }
    }
    
    // Check for negative cycle
    for (auto& [u, v, w] : edges) {
        if (dist[u] != INF && dist[u] + w < dist[v]) {
            return {}; // Negative cycle detected
        }
    }
    
    return dist;
}

// Floyd-Warshall - all pairs shortest path
vector<vector<int>> floydWarshall(vector<vector<int>>& graph, int V) {
    vector<vector<int>> dist = graph;
    
    // Initialize
    for (int i = 0; i < V; i++) {
        for (int j = 0; j < V; j++) {
            if (i != j && dist[i][j] == 0) {
                dist[i][j] = numeric_limits<int>::max() / 2; // Avoid overflow
            }
        }
    }
    
    // Try all intermediate vertices
    for (int k = 0; k < V; k++) {
        for (int i = 0; i < V; i++) {
            for (int j = 0; j < V; j++) {
                if (dist[i][k] + dist[k][j] < dist[i][j]) {
                    dist[i][j] = dist[i][k] + dist[k][j];
                }
            }
        }
    }
    
    return dist;
}

// ============================================================
// MINIMUM SPANNING TREE
// ============================================================

// Prim's algorithm
pair<int, vector<tuple<int, int, int>>> primMST(const GraphAdjList& graph) {
    vector<bool> visited(graph.V, false);
    int mstWeight = 0;
    vector<tuple<int, int, int>> mstEdges;
    
    // Min-heap: {weight, vertex, parent}
    priority_queue<tuple<int, int, int>, vector<tuple<int, int, int>>, greater<>> pq;
    pq.push({0, 0, -1});
    
    while (!pq.empty() && mstEdges.size() < graph.V - 1) {
        auto [w, u, parent] = pq.top();
        pq.pop();
        
        if (visited[u]) continue;
        
        visited[u] = true;
        mstWeight += w;
        if (parent != -1) {
            mstEdges.push_back({parent, u, w});
        }
        
        for (auto& [v, weight] : graph.adj[u]) {
            if (!visited[v]) {
                pq.push({weight, v, u});
            }
        }
    }
    
    return {mstWeight, mstEdges};
}

// Union-Find with path compression and union by rank
class UnionFind {
public:
    vector<int> parent, rank;
    int components;
    
    UnionFind(int n) : parent(n), rank(n, 0), components(n) {
        for (int i = 0; i < n; i++) parent[i] = i;
    }
    
    int find(int x) {
        if (parent[x] != x) {
            parent[x] = find(parent[x]); // Path compression
        }
        return parent[x];
    }
    
    bool unite(int x, int y) {
        int px = find(x), py = find(y);
        if (px == py) return false;
        
        // Union by rank
        if (rank[px] < rank[py]) swap(px, py);
        parent[py] = px;
        if (rank[px] == rank[py]) rank[px]++;
        
        components--;
        return true;
    }
    
    bool connected(int x, int y) {
        return find(x) == find(y);
    }
};

// Kruskal's algorithm
pair<int, vector<tuple<int, int, int>>> kruskalMST(vector<tuple<int, int, int>>& edges, int V) {
    // Sort by weight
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

// ============================================================
// TOPOLOGICAL SORT
// ============================================================

// Topological sort using DFS
vector<int> topoSortDFS(const GraphAdjList& graph) {
    vector<bool> visited(graph.V, false);
    vector<int> stack;
    
    function<void(int)> dfs = [&](int node) {
        visited[node] = true;
        for (auto& [neighbor, weight] : graph.adj[node]) {
            if (!visited[neighbor]) {
                dfs(neighbor);
            }
        }
        stack.push_back(node);
    };
    
    for (int i = 0; i < graph.V; i++) {
        if (!visited[i]) {
            dfs(i);
        }
    }
    
    reverse(stack.begin(), stack.end());
    return stack;
}

// Topological sort using Kahn's algorithm (BFS)
vector<int> topoSortKahn(const GraphAdjList& graph) {
    vector<int> inDegree(graph.V, 0);
    
    for (int u = 0; u < graph.V; u++) {
        for (auto& [v, weight] : graph.adj[u]) {
            inDegree[v]++;
        }
    }
    
    queue<int> q;
    for (int i = 0; i < graph.V; i++) {
        if (inDegree[i] == 0) {
            q.push(i);
        }
    }
    
    vector<int> result;
    while (!q.empty()) {
        int node = q.front();
        q.pop();
        result.push_back(node);
        
        for (auto& [neighbor, weight] : graph.adj[node]) {
            if (--inDegree[neighbor] == 0) {
                q.push(neighbor);
            }
        }
    }
    
    if (result.size() != graph.V) {
        return {}; // Cycle detected
    }
    
    return result;
}

// ============================================================
// CYCLE DETECTION
// ============================================================

// Cycle detection in undirected graph
bool hasCycleUndirected(const GraphAdjList& graph) {
    vector<bool> visited(graph.V, false);
    
    function<bool(int, int)> dfs = [&](int node, int parent) -> bool {
        visited[node] = true;
        
        for (auto& [neighbor, weight] : graph.adj[node]) {
            if (!visited[neighbor]) {
                if (dfs(neighbor, node)) return true;
            } else if (neighbor != parent) {
                return true; // Back edge = cycle
            }
        }
        return false;
    };
    
    for (int i = 0; i < graph.V; i++) {
        if (!visited[i]) {
            if (dfs(i, -1)) return true;
        }
    }
    return false;
}

// Cycle detection in directed graph
bool hasCycleDirected(const GraphAdjList& graph) {
    vector<bool> visited(graph.V, false);
    vector<bool> recStack(graph.V, false);
    
    function<bool(int)> dfs = [&](int node) -> bool {
        visited[node] = true;
        recStack[node] = true;
        
        for (auto& [neighbor, weight] : graph.adj[node]) {
            if (!visited[neighbor]) {
                if (dfs(neighbor)) return true;
            } else if (recStack[neighbor]) {
                return true; // Back edge in directed = cycle
            }
        }
        
        recStack[node] = false;
        return false;
    };
    
    for (int i = 0; i < graph.V; i++) {
        if (!visited[i]) {
            if (dfs(i)) return true;
        }
    }
    return false;
}

// ============================================================
// CONNECTED COMPONENTS & BIPARTITE
// ============================================================

// Count connected components
int countConnectedComponents(const GraphAdjList& graph) {
    vector<bool> visited(graph.V, false);
    int count = 0;
    
    function<void(int)> dfs = [&](int node) {
        visited[node] = true;
        for (auto& [neighbor, weight] : graph.adj[node]) {
            if (!visited[neighbor]) {
                dfs(neighbor);
            }
        }
    };
    
    for (int i = 0; i < graph.V; i++) {
        if (!visited[i]) {
            count++;
            dfs(i);
        }
    }
    
    return count;
}

// Check if graph is bipartite
bool isBipartite(const GraphAdjList& graph) {
    vector<int> color(graph.V, -1);
    
    auto bfs = [&](int start) -> bool {
        queue<int> q;
        q.push(start);
        color[start] = 0;
        
        while (!q.empty()) {
            int node = q.front();
            q.pop();
            
            for (auto& [neighbor, weight] : graph.adj[node]) {
                if (color[neighbor] == -1) {
                    color[neighbor] = 1 - color[node];
                    q.push(neighbor);
                } else if (color[neighbor] == color[node]) {
                    return false;
                }
            }
        }
        return true;
    };
    
    for (int i = 0; i < graph.V; i++) {
        if (color[i] == -1) {
            if (!bfs(i)) return false;
        }
    }
    return true;
}

// ============================================================
// UTILITY FUNCTIONS
// ============================================================

void printVector(const vector<int>& vec, const string& label) {
    cout << label << ": [";
    for (int i = 0; i < vec.size(); i++) {
        cout << vec[i];
        if (i < vec.size() - 1) cout << ", ";
    }
    cout << "]" << endl;
}

void printEdges(const vector<tuple<int, int, int>>& edges, const string& label) {
    cout << label << ":" << endl;
    for (auto& [u, v, w] : edges) {
        cout << "  " << u << " - " << v << " (weight: " << w << ")" << endl;
    }
}

// ============================================================
// EXAMPLE USAGE & TESTS
// ============================================================

void runExamples() {
    cout << string(50, '=') << endl;
    cout << "GRAPH TRAVERSAL" << endl;
    cout << string(50, '=') << endl;
    
    // Create graph
    //     0
    //    / \
    //   1   2
    //  /   / \
    // 3   3   4
    GraphAdjList graph(5);
    graph.addEdge(0, 1, 4);
    graph.addEdge(0, 2, 1);
    graph.addEdge(1, 3, 1);
    graph.addEdge(2, 1, 2);
    graph.addEdge(2, 3, 5);
    graph.addEdge(3, 4, 3);
    
    auto bfsResult = bfs(graph, 0);
    printVector(bfsResult, "\nBFS from node 0");
    
    auto dfsRecResult = dfsRecursive(graph, 0);
    printVector(dfsRecResult, "DFS from node 0 (recursive)");
    
    auto dfsIterResult = dfsIterative(graph, 0);
    printVector(dfsIterResult, "DFS from node 0 (iterative)");
    
    auto shortestPath = bfsShortestPath(graph, 0, 4);
    printVector(shortestPath, "Shortest path 0->4");
    
    cout << "\n" << string(50, '=') << endl;
    cout << "DIJKSTRA'S ALGORITHM" << endl;
    cout << string(50, '=') << endl;
    
    auto distances = dijkstra(graph, 0);
    printVector(distances, "\nDistances from node 0");
    
    auto [dist, path] = dijkstraWithPath(graph, 0, 4);
    cout << "\nShortest path 0->4: distance=" << dist << endl;
    printVector(path, "Path");
    
    cout << "\n" << string(50, '=') << endl;
    cout << "MINIMUM SPANNING TREE" << endl;
    cout << string(50, '=') << endl;
    
    auto [primWeight, primEdges] = primMST(graph);
    cout << "\nPrim's MST weight: " << primWeight << endl;
    printEdges(primEdges, "Prim's MST edges");
    
    // For Kruskal, we need edge list format
    vector<tuple<int, int, int>> edgesForKruskal;
    for (int u = 0; u < graph.V; u++) {
        for (auto& [v, w] : graph.adj[u]) {
            if (u < v) { // Avoid duplicates for undirected
                edgesForKruskal.push_back({w, u, v});
            }
        }
    }
    
    auto [kruskalWeight, kruskalEdges] = kruskalMST(edgesForKruskal, graph.V);
    cout << "\nKruskal's MST weight: " << kruskalWeight << endl;
    printEdges(kruskalEdges, "Kruskal's MST edges");
    
    cout << "\n" << string(50, '=') << endl;
    cout << "TOPOLOGICAL SORT" << endl;
    cout << string(50, '=') << endl;
    
    // Create DAG
    //  5 -> 0 -> 4
    //  |    |    |
    //  v    v    v
    //  2 -> 3 -> 1
    GraphAdjList dag(6, true);
    dag.addEdge(5, 0);
    dag.addEdge(5, 2);
    dag.addEdge(4, 0);
    dag.addEdge(4, 1);
    dag.addEdge(2, 3);
    dag.addEdge(3, 1);
    
    auto topoDFS = topoSortDFS(dag);
    printVector(topoDFS, "\nTopo sort (DFS)");
    
    auto topoKahn = topoSortKahn(dag);
    printVector(topoKahn, "Topo sort (Kahn)");
    
    cout << "\n" << string(50, '=') << endl;
    cout << "CYCLE DETECTION" << endl;
    cout << string(50, '=') << endl;
    
    cout << "\nUndirected graph has cycle: " << (hasCycleUndirected(graph) ? "Yes" : "No") << endl;
    cout << "Directed DAG has cycle: " << (hasCycleDirected(dag) ? "Yes" : "No") << endl;
    
    // Create directed graph with cycle
    GraphAdjList cyclicGraph(3, true);
    cyclicGraph.addEdge(0, 1);
    cyclicGraph.addEdge(1, 2);
    cyclicGraph.addEdge(2, 0); // Creates cycle
    cout << "Directed cyclic graph has cycle: " << (hasCycleDirected(cyclicGraph) ? "Yes" : "No") << endl;
    
    cout << "\n" << string(50, '=') << endl;
    cout << "BIPARTITE CHECK" << endl;
    cout << string(50, '=') << endl;
    
    // Bipartite graph: 0-1-2-3-0 (even cycle)
    GraphAdjList bipartiteGraph(4);
    bipartiteGraph.addEdge(0, 1);
    bipartiteGraph.addEdge(1, 2);
    bipartiteGraph.addEdge(2, 3);
    bipartiteGraph.addEdge(3, 0);
    cout << "\nIs bipartite: " << (isBipartite(bipartiteGraph) ? "Yes" : "No") << endl;
    
    // Non-bipartite: triangle (odd cycle)
    GraphAdjList triangle(3);
    triangle.addEdge(0, 1);
    triangle.addEdge(1, 2);
    triangle.addEdge(2, 0);
    cout << "Triangle is bipartite: " << (isBipartite(triangle) ? "Yes" : "No") << endl;
    
    cout << "\n" << string(50, '=') << endl;
    cout << "CONNECTED COMPONENTS" << endl;
    cout << string(50, '=') << endl;
    
    // Disconnected graph: {0,1}, {2,3}, {4}
    GraphAdjList disconnected(5);
    disconnected.addEdge(0, 1);
    disconnected.addEdge(2, 3);
    // Node 4 is isolated
    cout << "\nNumber of components: " << countConnectedComponents(disconnected) << endl;
}

int main() {
    runExamples();
    return 0;
}
