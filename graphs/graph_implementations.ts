/**
 * Graph Algorithms - Complete TypeScript Implementations for Interview Prep
 * Run: npx ts-node graph_implementations.ts
 * Or compile: tsc graph_implementations.ts && node graph_implementations.js
 */

// Type definitions
type AdjacencyList = Map<number, [number, number][]>;
type Edge = [number, number, number]; // [u, v, weight]

// ============================================================
// GRAPH REPRESENTATIONS
// ============================================================

class GraphAdjList {
    public adj: AdjacencyList;
    public V: number;
    private directed: boolean;

    constructor(vertices: number, directed: boolean = false) {
        this.V = vertices;
        this.directed = directed;
        this.adj = new Map();
        for (let i = 0; i < vertices; i++) {
            this.adj.set(i, []);
        }
    }

    addEdge(u: number, v: number, weight: number = 1): void {
        this.adj.get(u)!.push([v, weight]);
        if (!this.directed) {
            this.adj.get(v)!.push([u, weight]);
        }
    }

    getNeighbors(u: number): [number, number][] {
        return this.adj.get(u) || [];
    }
}

class GraphAdjMatrix {
    public V: number;
    public matrix: number[][];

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

    getNeighbors(u: number): [number, number][] {
        const neighbors: [number, number][] = [];
        for (let v = 0; v < this.V; v++) {
            if (this.matrix[u][v] !== 0) neighbors.push([v, this.matrix[u][v]]);
        }
        return neighbors;
    }
}

// ============================================================
// GRAPH TRAVERSAL
// ============================================================

function bfs(adj: AdjacencyList, start: number): number[] {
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

function bfsShortestPath(adj: AdjacencyList, start: number, end: number): number[] {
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

function dfsRecursive(adj: AdjacencyList, node: number, visited = new Set<number>()): number[] {
    visited.add(node);
    const result = [node];
    for (const [neighbor] of adj.get(node) || []) {
        if (!visited.has(neighbor)) result.push(...dfsRecursive(adj, neighbor, visited));
    }
    return result;
}

function dfsIterative(adj: AdjacencyList, start: number): number[] {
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
                if (!visited.has(neighbors[i][0])) stack.push(neighbors[i][0]);
            }
        }
    }
    return result;
}

// ============================================================
// SHORTEST PATH ALGORITHMS
// ============================================================

function dijkstra(adj: AdjacencyList, start: number, V: number): number[] {
    const dist = Array(V).fill(Infinity);
    dist[start] = 0;
    const pq: [number, number][] = [[0, start]]; // [distance, node]

    while (pq.length) {
        const [d, u] = pq.shift()!;
        if (d > dist[u]) continue;
        for (const [v, weight] of adj.get(u) || []) {
            if (dist[u] + weight < dist[v]) {
                dist[v] = dist[u] + weight;
                pq.push([dist[v], v]);
                pq.sort((a, b) => a[0] - b[0]);
            }
        }
    }
    return dist;
}

function dijkstraWithPath(adj: AdjacencyList, start: number, end: number, V: number): [number, number[]] {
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

function bellmanFord(edges: Edge[], V: number, start: number): number[] | null {
    const dist = Array(V).fill(Infinity);
    dist[start] = 0;

    for (let i = 0; i < V - 1; i++) {
        for (const [u, v, w] of edges) {
            if (dist[u] !== Infinity && dist[u] + w < dist[v]) dist[v] = dist[u] + w;
        }
    }
    for (const [u, v, w] of edges) {
        if (dist[u] !== Infinity && dist[u] + w < dist[v]) return null; // Negative cycle
    }
    return dist;
}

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

// ============================================================
// MINIMUM SPANNING TREE
// ============================================================

function prim(adj: AdjacencyList, V: number): [number, [number, number, number][]] {
    const visited = Array(V).fill(false);
    let mstWeight = 0;
    const mstEdges: [number, number, number][] = [];
    const pq: [number, number, number][] = [[0, 0, -1]]; // [weight, vertex, parent]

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

function kruskal(edges: Edge[], V: number): [number, Edge[]] {
    edges.sort((a, b) => a[0] - b[0]);
    const uf = new UnionFind(V);
    let mstWeight = 0;
    const mstEdges: Edge[] = [];

    for (const [w, u, v] of edges) {
        if (uf.union(u, v)) {
            mstWeight += w;
            mstEdges.push([u, v, w]);
            if (mstEdges.length === V - 1) break;
        }
    }
    return [mstWeight, mstEdges];
}

// ============================================================
// TOPOLOGICAL SORT
// ============================================================

function topoSortDFS(adj: AdjacencyList, V: number): number[] {
    const visited = new Set<number>();
    const stack: number[] = [];

    const dfs = (node: number) => {
        visited.add(node);
        for (const [neighbor] of adj.get(node) || [])
            if (!visited.has(neighbor)) dfs(neighbor);
        stack.push(node);
    };

    for (let i = 0; i < V; i++)
        if (!visited.has(i)) dfs(i);
    return stack.reverse();
}

function topoSortKahn(adj: AdjacencyList, V: number): number[] {
    const inDegree = Array(V).fill(0);
    for (const [, neighbors] of adj)
        for (const [v] of neighbors) inDegree[v]++;
    const queue: number[] = [];
    for (let i = 0; i < V; i++)
        if (inDegree[i] === 0) queue.push(i);
    const result: number[] = [];

    while (queue.length) {
        const node = queue.shift()!;
        result.push(node);
        for (const [neighbor] of adj.get(node) || [])
            if (--inDegree[neighbor] === 0) queue.push(neighbor);
    }
    return result.length === V ? result : [];
}

// ============================================================
// CYCLE DETECTION
// ============================================================

function hasCycleUndirected(adj: AdjacencyList, V: number): boolean {
    const visited = new Set<number>();

    const dfs = (node: number, parent: number): boolean => {
        visited.add(node);
        for (const [neighbor] of adj.get(node) || []) {
            if (!visited.has(neighbor)) { if (dfs(neighbor, node)) return true; }
            else if (neighbor !== parent) return true;
        }
        return false;
    };

    for (let i = 0; i < V; i++)
        if (!visited.has(i) && dfs(i, -1)) return true;
    return false;
}

function hasCycleDirected(adj: AdjacencyList, V: number): boolean {
    const visited = new Set<number>();
    const recStack = new Set<number>();

    const dfs = (node: number): boolean => {
        visited.add(node);
        recStack.add(node);
        for (const [neighbor] of adj.get(node) || []) {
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

// ============================================================
// CONNECTED COMPONENTS & BIPARTITE
// ============================================================

function countConnectedComponents(adj: AdjacencyList, n: number): number {
    const visited = new Set<number>();
    let count = 0;

    const dfs = (node: number) => {
        visited.add(node);
        for (const [neighbor] of adj.get(node) || [])
            if (!visited.has(neighbor)) dfs(neighbor);
    };

    for (let i = 0; i < n; i++) {
        if (!visited.has(i)) {
            count++;
            dfs(i);
        }
    }
    return count;
}

function isBipartite(adj: AdjacencyList, V: number): boolean {
    const color = Array(V).fill(-1);

    const bfs = (start: number): boolean => {
        const queue = [start];
        color[start] = 0;
        while (queue.length) {
            const node = queue.shift()!;
            for (const [neighbor] of adj.get(node) || []) {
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

// ============================================================
// EXAMPLES & TESTS
// ============================================================

function runExamples(): void {
    console.log("=".repeat(50));
    console.log("GRAPH TRAVERSAL");
    console.log("=".repeat(50));

    const graph = new GraphAdjList(5);
    graph.addEdge(0, 1, 4);
    graph.addEdge(0, 2, 1);
    graph.addEdge(1, 3, 1);
    graph.addEdge(2, 1, 2);
    graph.addEdge(2, 3, 5);
    graph.addEdge(3, 4, 3);

    console.log(`\nBFS from node 0: ${bfs(graph.adj, 0)}`);
    console.log(`DFS from node 0 (recursive): ${dfsRecursive(graph.adj, 0)}`);
    console.log(`DFS from node 0 (iterative): ${dfsIterative(graph.adj, 0)}`);
    console.log(`Shortest path 0->4: ${bfsShortestPath(graph.adj, 0, 4)}`);

    console.log("\n" + "=".repeat(50));
    console.log("DIJKSTRA'S ALGORITHM");
    console.log("=".repeat(50));

    const distances = dijkstra(graph.adj, 0, 5);
    console.log(`\nDistances from node 0: ${distances}`);

    const [dist, path] = dijkstraWithPath(graph.adj, 0, 4, 5);
    console.log(`Shortest path 0->4: distance=${dist}, path=${path}`);

    console.log("\n" + "=".repeat(50));
    console.log("MINIMUM SPANNING TREE");
    console.log("=".repeat(50));

    const [primWeight, primEdges] = prim(graph.adj, 5);
    console.log(`\nPrim's MST weight: ${primWeight}`);
    console.log(`Prim's MST edges: ${JSON.stringify(primEdges)}`);

    const edgesForKruskal: Edge[] = [];
    for (const [u, neighbors] of graph.adj) {
        for (const [v, w] of neighbors) {
            if (u < v) edgesForKruskal.push([w, u, v]);
        }
    }
    const [kruskalWeight, kruskalEdges] = kruskal(edgesForKruskal, 5);
    console.log(`Kruskal's MST weight: ${kruskalWeight}`);
    console.log(`Kruskal's MST edges: ${JSON.stringify(kruskalEdges)}`);

    console.log("\n" + "=".repeat(50));
    console.log("TOPOLOGICAL SORT");
    console.log("=".repeat(50));

    const dag = new GraphAdjList(6, true);
    dag.addEdge(5, 0);
    dag.addEdge(5, 2);
    dag.addEdge(4, 0);
    dag.addEdge(4, 1);
    dag.addEdge(2, 3);
    dag.addEdge(3, 1);

    console.log(`\nTopo sort (DFS): ${topoSortDFS(dag.adj, 6)}`);
    console.log(`Topo sort (Kahn): ${topoSortKahn(dag.adj, 6)}`);

    console.log("\n" + "=".repeat(50));
    console.log("CYCLE DETECTION");
    console.log("=".repeat(50));

    console.log(`\nUndirected graph has cycle: ${hasCycleUndirected(graph.adj, 5)}`);
    console.log(`Directed DAG has cycle: ${hasCycleDirected(dag.adj, 6)}`);

    const cyclic = new GraphAdjList(3, true);
    cyclic.addEdge(0, 1);
    cyclic.addEdge(1, 2);
    cyclic.addEdge(2, 0);
    console.log(`Directed cyclic graph has cycle: ${hasCycleDirected(cyclic.adj, 3)}`);

    console.log("\n" + "=".repeat(50));
    console.log("BIPARTITE CHECK");
    console.log("=".repeat(50));

    const bipartite = new GraphAdjList(4);
    bipartite.addEdge(0, 1);
    bipartite.addEdge(1, 2);
    bipartite.addEdge(2, 3);
    bipartite.addEdge(3, 0);
    console.log(`\nIs bipartite: ${isBipartite(bipartite.adj, 4)}`);

    const triangle = new GraphAdjList(3);
    triangle.addEdge(0, 1);
    triangle.addEdge(1, 2);
    triangle.addEdge(2, 0);
    console.log(`Triangle is bipartite: ${isBipartite(triangle.adj, 3)}`);

    console.log("\n" + "=".repeat(50));
    console.log("CONNECTED COMPONENTS");
    console.log("=".repeat(50));

    const disconnected = new GraphAdjList(5);
    disconnected.addEdge(0, 1);
    disconnected.addEdge(2, 3);
    console.log(`\nNumber of components: ${countConnectedComponents(disconnected.adj, 5)}`);
}

runExamples();
