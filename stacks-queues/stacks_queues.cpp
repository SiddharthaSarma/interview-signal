// Stacks & Queues — complete interview implementation (C++17).
//
// Compile:  g++ -std=c++17 -Wall -Wextra -o stacks_queues stacks-queues/stacks_queues.cpp
// Run:      ./stacks_queues

#include <iostream>
#include <string>
#include <vector>
#include <stack>
#include <queue>
#include <deque>
#include <algorithm>
#include <climits>

using namespace std;

// ---------------------------------------------------------------------------
// Interview patterns (C++ std::stack / std::queue already cover the basics)
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

static int allPass = 1;

void expectBool(bool actual, bool expected, const string& name) {
    bool ok = actual == expected;
    if (!ok) allPass = 0;
    cout << "  [" << (ok ? "PASS" : "FAIL") << "] " << name
         << ": got " << (actual ? "true" : "false")
         << ", expected " << (expected ? "true" : "false") << "\n";
}

void expectInt(int actual, int expected, const string& name) {
    bool ok = actual == expected;
    if (!ok) allPass = 0;
    cout << "  [" << (ok ? "PASS" : "FAIL") << "] " << name
         << ": got " << actual << ", expected " << expected << "\n";
}

void expectVec(const vector<int>& actual, const vector<int>& expected, const string& name) {
    bool ok = actual == expected;
    if (!ok) allPass = 0;
    cout << "  [" << (ok ? "PASS" : "FAIL") << "] " << name << ": got [";
    for (size_t i = 0; i < actual.size(); i++) cout << (i ? ", " : "") << actual[i];
    cout << "], expected [";
    for (size_t i = 0; i < expected.size(); i++) cout << (i ? ", " : "") << expected[i];
    cout << "]\n";
}

int main() {
    cout << "== std::stack / std::queue basics ==\n";
    stack<int> stk;
    for (int x : {1, 2, 3}) stk.push(x);
    expectInt(stk.top(), 3, "stack LIFO top");
    stk.pop();
    expectInt(stk.top(), 2, "stack top after pop");
    expectInt((int)stk.size(), 2, "stack size");

    queue<int> q;
    for (int x : {1, 2, 3}) q.push(x);
    expectInt(q.front(), 1, "queue FIFO front");
    q.pop();
    expectInt(q.front(), 2, "queue front after pop");

    cout << "== next greater element ==\n";
    expectVec(nextGreaterElement({4, 5, 2, 25}), {5, 25, 25, -1}, "NGE basic");
    expectVec(nextGreaterElement({2, 1, 3}), {3, 3, -1}, "NGE with smaller then bigger");

    cout << "== valid parentheses ==\n";
    expectBool(isValidParentheses("()[]{}"), true, "balanced");
    expectBool(isValidParentheses("([)]"), false, "crossed brackets");
    expectBool(isValidParentheses("(]"), false, "mismatched close");
    expectBool(isValidParentheses(""), true, "empty is balanced");

    cout << "== min stack ==\n";
    MinStack m;
    m.push(-2); m.push(0); m.push(-3);
    expectInt(m.getMin(), -3, "min after -2,0,-3");
    m.pop();
    expectInt(m.top(), 0, "top after pop");
    expectInt(m.getMin(), -2, "min after popping -3");

    cout << "== daily temperatures ==\n";
    expectVec(dailyTemperatures({73, 74, 75, 71, 69, 72, 76, 73}),
              {1, 1, 4, 2, 1, 1, 0, 0}, "days to warmer");

    cout << "== max sliding window ==\n";
    expectVec(maxSlidingWindow({1, 3, -1, -3, 5, 3, 6, 7}, 3),
              {3, 3, 5, 5, 6, 7}, "sliding window max");

    cout << "== eval RPN ==\n";
    expectInt(evalRPN({"2", "1", "+", "3", "*"}), 9, "RPN (2+1)*3");
    expectInt(evalRPN({"10", "6", "9", "3", "+", "-11", "*", "/", "*", "17", "+", "5", "+"}),
              22, "RPN long");

    cout << "== validate stack sequences ==\n";
    expectBool(validStackSequences({1, 2, 3, 4, 5}, {4, 5, 3, 2, 1}), true, "valid sequence");
    expectBool(validStackSequences({1, 2, 3, 4, 5}, {4, 3, 5, 1, 2}), false, "invalid sequence");

    cout << "\n" << (allPass ? "ALL TESTS PASSED" : "SOME TESTS FAILED") << "\n";
    return allPass ? 0 : 1;
}
