// Heaps & Priority Queues — complete interview implementation (TypeScript).
//
// Run:      npx ts-node heaps/heaps.ts
// Or:       tsc --strict heaps/heaps.ts && node heaps.js

declare const process: { exit(code?: number): void };

// ---------------------------------------------------------------------------
// Core data structures
// ---------------------------------------------------------------------------

class MinHeap {
    private data: number[] = [];

    push(x: number): void {
        this.data.push(x);
        this.siftUp(this.data.length - 1);
    }

    pop(): number {
        const top = this.data[0];
        const last = this.data.pop()!;
        if (this.data.length) {
            this.data[0] = last;
            this.siftDown(0);
        }
        return top;
    }

    peek(): number { return this.data[0]; }
    size(): number { return this.data.length; }

    private siftUp(i: number): void {
        while (i > 0) {
            const parent = (i - 1) >> 1;
            if (this.data[parent] <= this.data[i]) break;
            [this.data[parent], this.data[i]] = [this.data[i], this.data[parent]];
            i = parent;
        }
    }

    private siftDown(i: number): void {
        const n = this.data.length;
        while (true) {
            const left = 2 * i + 1, right = 2 * i + 2;
            let smallest = i;
            if (left < n && this.data[left] < this.data[smallest]) smallest = left;
            if (right < n && this.data[right] < this.data[smallest]) smallest = right;
            if (smallest === i) break;
            [this.data[smallest], this.data[i]] = [this.data[i], this.data[smallest]];
            i = smallest;
        }
    }
}

// ---------------------------------------------------------------------------
// Interview patterns
// ---------------------------------------------------------------------------

class ListNode {
    val: number;
    next: ListNode | null;
    constructor(val: number, next: ListNode | null = null) {
        this.val = val;
        this.next = next;
    }
}

function listToNodes(values: number[]): ListNode {
    let head: ListNode | null = null;
    for (const v of [...values].reverse()) head = new ListNode(v, head);
    return head!;
}

function kthLargest(nums: number[], k: number): number {
    const heap = new MinHeap();
    for (const x of nums) {
        heap.push(x);
        if (heap.size() > k) heap.pop();
    }
    return heap.peek();
}

function topKFrequent(nums: number[], k: number): number[] {
    const counts = new Map<number, number>();
    for (const x of nums) counts.set(x, (counts.get(x) ?? 0) + 1);

    // Min-heap on frequency via a custom comparator is awkward with a bare heap;
    // store [freq, value] pairs and compare lexicographically on freq.
    const heap: [number, number][] = [];
    const pushPair = (pair: [number, number]) => {
        heap.push(pair);
        let i = heap.length - 1;
        while (i > 0) {
            const p = (i - 1) >> 1;
            if (heap[p][0] <= heap[i][0]) break;
            [heap[p], heap[i]] = [heap[i], heap[p]];
            i = p;
        }
    };
    const popPair = (): [number, number] => {
        const top = heap[0];
        const last = heap.pop()!;
        if (heap.length) {
            heap[0] = last;
            let i = 0;
            while (true) {
                const l = 2 * i + 1, r = 2 * i + 2;
                let s = i;
                if (l < heap.length && heap[l][0] < heap[s][0]) s = l;
                if (r < heap.length && heap[r][0] < heap[s][0]) s = r;
                if (s === i) break;
                [heap[s], heap[i]] = [heap[i], heap[s]];
                i = s;
            }
        }
        return top;
    };

    for (const [value, freq] of counts) {
        pushPair([freq, value]);
        if (heap.length > k) popPair();
    }
    return heap.map(pair => pair[1]);
}

function mergeKSorted(lists: ListNode[]): number[] {
    // Min-heap of [value, listIndex]; index breaks ties (no pointer compare).
    const heap: [number, number][] = [];
    const cursors: (ListNode | null)[] = lists.slice();
    const pushEntry = (e: [number, number]) => {
        heap.push(e);
        let i = heap.length - 1;
        while (i > 0) {
            const p = (i - 1) >> 1;
            if (heap[p][0] <= heap[i][0]) break;
            [heap[p], heap[i]] = [heap[i], heap[p]];
            i = p;
        }
    };
    const popEntry = (): [number, number] => {
        const top = heap[0];
        const last = heap.pop()!;
        if (heap.length) {
            heap[0] = last;
            let i = 0;
            while (true) {
                const l = 2 * i + 1, r = 2 * i + 2;
                let s = i;
                if (l < heap.length && heap[l][0] < heap[s][0]) s = l;
                if (r < heap.length && heap[r][0] < heap[s][0]) s = r;
                if (s === i) break;
                [heap[s], heap[i]] = [heap[i], heap[s]];
                i = s;
            }
        }
        return top;
    };

    for (let i = 0; i < cursors.length; i++) {
        if (cursors[i]) pushEntry([cursors[i]!.val, i]);
    }
    const result: number[] = [];
    while (heap.length) {
        const [val, i] = popEntry();
        result.push(val);
        cursors[i] = cursors[i]!.next;
        if (cursors[i]) pushEntry([cursors[i]!.val, i]);
    }
    return result;
}

class MedianFinder {
    // lowHeap: max-heap (negated values) for the left half; highHeap: right half.
    private highHeap = new MinHeap();
    private lowHeap = new MinHeap();

    addNum(num: number): void {
        this.lowHeap.push(-num);                          // into max-heap (negated)
        this.highHeap.push(-this.lowHeap.pop()!);         // move largest of low to high
        if (this.lowHeap.size() < this.highHeap.size()) {
            this.lowHeap.push(-this.highHeap.pop()!);     // rebalance
        }
    }

    findMedian(): number {
        if (this.lowHeap.size() > this.highHeap.size()) return -this.lowHeap.peek();
        return (-this.lowHeap.peek() + this.highHeap.peek()) / 2;
    }
}

function kClosest(points: number[][], k: number): number[][] {
    // Max-heap of size k on distance: push (negated dist) into a min-heap.
    const heap: [number, number, number][] = [];  // [-dist, x, y]
    const pushT = (t: [number, number, number]) => {
        heap.push(t);
        let i = heap.length - 1;
        while (i > 0) {
            const p = (i - 1) >> 1;
            if (heap[p][0] <= heap[i][0]) break;
            [heap[p], heap[i]] = [heap[i], heap[p]];
            i = p;
        }
    };
    const popT = (): [number, number, number] => {
        const top = heap[0];
        const last = heap.pop()!;
        if (heap.length) {
            heap[0] = last;
            let i = 0;
            while (true) {
                const l = 2 * i + 1, r = 2 * i + 2;
                let s = i;
                if (l < heap.length && heap[l][0] < heap[s][0]) s = l;
                if (r < heap.length && heap[r][0] < heap[s][0]) s = r;
                if (s === i) break;
                [heap[s], heap[i]] = [heap[i], heap[s]];
                i = s;
            }
        }
        return top;
    };

    for (const [x, y] of points) {
        const dist = x * x + y * y;
        pushT([-dist, x, y]);
        if (heap.length > k) popT();
    }
    return heap.map(([, x, y]) => [x, y]);
}

function lastStoneWeight(stones: number[]): number {
    const heap = new MinHeap();
    for (const s of stones) heap.push(-s);  // max-heap via negation
    while (heap.size() > 1) {
        const a = -heap.pop()!;
        const b = -heap.pop()!;
        if (a !== b) heap.push(-(a - b));
    }
    return heap.size() ? -heap.peek() : 0;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

let allPass = true;

function expect(actual: unknown, expected: unknown, name: string): void {
    const ok = JSON.stringify(actual) === JSON.stringify(expected);
    if (!ok) allPass = false;
    console.log(`  [${ok ? 'PASS' : 'FAIL'}] ${name}: got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`);
}

console.log('== MinHeap from scratch ==');
const mh = new MinHeap();
for (const x of [5, 3, 8, 1, 9, 2]) mh.push(x);
const popped: number[] = [];
while (mh.size()) popped.push(mh.pop());
expect(popped, [1, 2, 3, 5, 8, 9], 'min-heap pops sorted ascending');

console.log('== kth largest ==');
expect(kthLargest([3, 2, 1, 5, 6, 4], 2), 5, 'kth largest 2');
expect(kthLargest([3, 2, 3, 1, 2, 4, 5, 5, 6], 4), 4, 'kth largest 4');

console.log('== top k frequent ==');
expect(topKFrequent([1, 1, 1, 2, 2, 3], 2).sort(), [1, 2], 'top k frequent');

console.log('== merge k sorted ==');
expect(mergeKSorted([listToNodes([1, 4, 5]), listToNodes([1, 3, 4]), listToNodes([2, 6])]),
    [1, 1, 2, 3, 4, 4, 5, 6], 'merge k sorted lists');

console.log('== median finder ==');
const mf = new MedianFinder();
mf.addNum(1); mf.addNum(2);
expect(mf.findMedian(), 1.5, 'median of [1,2]');
mf.addNum(3);
expect(mf.findMedian(), 2, 'median of [1,2,3]');
mf.addNum(4);
expect(mf.findMedian(), 2.5, 'median of [1,2,3,4]');

console.log('== k closest ==');
expect(kClosest([[1, 3], [-2, 2]], 1).sort(), [[-2, 2]], 'k closest to origin');

console.log('== last stone weight ==');
expect(lastStoneWeight([2, 7, 4, 1, 8, 1]), 1, 'last stone weight');

console.log('');
console.log(allPass ? 'ALL TESTS PASSED' : 'SOME TESTS FAILED');
process.exit(allPass ? 0 : 1);
