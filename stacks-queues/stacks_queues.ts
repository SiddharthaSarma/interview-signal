// Stacks & Queues — complete interview implementation (TypeScript).
//
// Run:      npx ts-node stacks-queues/stacks_queues.ts
// Or:       tsc --strict stacks-queues/stacks_queues.ts && node stacks_queues.js

declare const process: { exit(code?: number): void };

// ---------------------------------------------------------------------------
// Core data structures
// ---------------------------------------------------------------------------

class Stack<T> {
    private data: T[] = [];

    push(x: T): void { this.data.push(x); }
    pop(): T { return this.data.pop()!; }
    peek(): T { return this.data[this.data.length - 1]; }
    isEmpty(): boolean { return this.data.length === 0; }
    size(): number { return this.data.length; }
}

class Queue<T> {
    private data: T[] = [];

    enqueue(x: T): void { this.data.push(x); }
    dequeue(): T { return this.data.shift()!; }
    peek(): T { return this.data[0]; }
    isEmpty(): boolean { return this.data.length === 0; }
    size(): number { return this.data.length; }
}

class Deque<T> {
    private data: T[] = [];

    pushFront(x: T): void { this.data.unshift(x); }
    pushBack(x: T): void { this.data.push(x); }
    popFront(): T { return this.data.shift()!; }
    popBack(): T { return this.data.pop()!; }
    isEmpty(): boolean { return this.data.length === 0; }
}

// ---------------------------------------------------------------------------
// Interview patterns
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

let allPass = true;

function expect(actual: unknown, expected: unknown, name: string): void {
    const ok = JSON.stringify(actual) === JSON.stringify(expected);
    if (!ok) allPass = false;
    console.log(`  [${ok ? 'PASS' : 'FAIL'}] ${name}: got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`);
}

console.log('== stack / queue / deque basics ==');
const s = new Stack<number>();
for (const x of [1, 2, 3]) s.push(x);
expect(s.pop(), 3, 'stack LIFO pop');
expect(s.peek(), 2, 'stack peek');
expect(s.size(), 2, 'stack size');

const q = new Queue<number>();
for (const x of [1, 2, 3]) q.enqueue(x);
expect(q.dequeue(), 1, 'queue FIFO dequeue');
expect(q.peek(), 2, 'queue peek');

const d = new Deque<number>();
d.pushFront(1); d.pushBack(2); d.pushFront(0);
expect(d.popFront(), 0, 'deque pop front');
expect(d.popBack(), 2, 'deque pop back');

console.log('== next greater element ==');
expect(nextGreaterElement([4, 5, 2, 25]), [5, 25, 25, -1], 'NGE basic');
expect(nextGreaterElement([2, 1, 3]), [3, 3, -1], 'NGE with smaller then bigger');

console.log('== valid parentheses ==');
expect(isValidParentheses('()[]{}'), true, 'balanced');
expect(isValidParentheses('([)]'), false, 'crossed brackets');
expect(isValidParentheses('(]'), false, 'mismatched close');
expect(isValidParentheses(''), true, 'empty is balanced');

console.log('== min stack ==');
const m = new MinStack();
for (const x of [-2, 0, -3]) m.push(x);
expect(m.getMin(), -3, 'min after -2,0,-3');
m.pop();
expect(m.top(), 0, 'top after pop');
expect(m.getMin(), -2, 'min after popping -3');

console.log('== daily temperatures ==');
expect(dailyTemperatures([73, 74, 75, 71, 69, 72, 76, 73]), [1, 1, 4, 2, 1, 1, 0, 0], 'days to warmer');

console.log('== max sliding window ==');
expect(maxSlidingWindow([1, 3, -1, -3, 5, 3, 6, 7], 3), [3, 3, 5, 5, 6, 7], 'sliding window max');

console.log('== eval RPN ==');
expect(evalRPN(['2', '1', '+', '3', '*']), 9, 'RPN (2+1)*3');
expect(evalRPN(['10', '6', '9', '3', '+', '-11', '*', '/', '*', '17', '+', '5', '+']), 22, 'RPN long');

console.log('== validate stack sequences ==');
expect(validStackSequences([1, 2, 3, 4, 5], [4, 5, 3, 2, 1]), true, 'valid sequence');
expect(validStackSequences([1, 2, 3, 4, 5], [4, 3, 5, 1, 2]), false, 'invalid sequence');

console.log('');
console.log(allPass ? 'ALL TESTS PASSED' : 'SOME TESTS FAILED');
process.exit(allPass ? 0 : 1);
