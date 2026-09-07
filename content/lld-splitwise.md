# LLD Problem: Splitwise (Simplified)

> **📘 Part of [LLD Machine Coding Problems](lld-problems.md)** — the other worked problems, the answer skeleton, and interview Q&A live there.


**Prompt**: *"Users share expenses — equally, by exact amounts, or by percent. Show each user's net balance and the minimum set of transfers that clears all debt."*

### Requirements

| In scope | Out of scope (say so out loud) |
|---|---|
| Add expense: payer, amount, split among participants | Payments/ledger of actual bank transfers |
| Split modes: EQUAL, EXACT, PERCENT (validated) | Groups, comments, activity feed |
| `balances()`: net per user (+owed / -owes) | Currency conversion |
| `settle()`: minimal-ish transfer list, **guaranteed to terminate** | Multi-currency, foreign exchange |

**Edge cases**: exact split doesn't sum to the amount; percents don't sum to 100; rounding drift (0.01s); a user both pays and owes in the same expense; settle with a user at zero; **a non-divisible amount (10 split 3 ways) that used to infinite-loop**.

### Class Design

Three decisions to narrate:

1. **Split modes are Strategies** that *validate and compute shares* — the `BalanceSheet` never learns how a split was derived.
2. **Settlement operates on net balances, not pairwise debts** — Bob owing Alice 10 while Alice owes Bob 10 must collapse to zero, which is exactly what netting buys you.
3. **Rounding is a correctness issue, not cosmetics.** `10.00 / 3` rounds to `3.33 × 3 = 9.99` — a 0.01 residual that makes balances sum to 0.01 and `settle()` loop forever (self-transfers). The fix: every split gives the rounding remainder to the first participant so shares **always sum exactly to the expense**, and `settle()` has a residual guard as a last line of defense. This is worth telling the interviewer unprompted — it's a classic machine-coding trap.

```mermaid
classDiagram
    class SplitStrategy {
        <<abstract>>
        +shares(amount, participants)* Dict
    }
    class EqualSplit {
        +remainder to first participant
    }
    class ExactSplit {
        -amounts: Dict
    }
    class PercentSplit {
        -percents: Dict
        +remainder to first participant
    }
    class User {
        +name: str
    }
    class Expense {
        +paid_by: User
        +amount: float
        +shares: Dict
    }
    class BalanceSheet {
        +expenses: List~Expense~
        +add_expense(paid_by, amount, strategy, participants) Expense
        +balances() Dict
        +settle() List
    }
    SplitStrategy <|-- EqualSplit
    SplitStrategy <|-- ExactSplit
    SplitStrategy <|-- PercentSplit
    BalanceSheet "1" o-- "0..*" Expense : records
    Expense "1" --> "1" User : paid_by
    BalanceSheet ..> SplitStrategy : computes shares
```

### Implementation

Runnable files: [lld/splitwise.py](lld/splitwise.py) · [lld/splitwise.cpp](lld/splitwise.cpp).

**C++**
```cpp
// Splitwise (simplified) - expenses, shares, debt settlement
// (C++ twin of splitwise.py).
// Split strategies are pluggable (Strategy pattern); settle() greedily
// matches the biggest debtor against the biggest creditor.
#include <cassert>
#include <cmath>
#include <iostream>
#include <map>
#include <set>
#include <stdexcept>
#include <string>
#include <tuple>
#include <utility>
#include <vector>

struct User {
    std::string name;
    bool operator<(const User& other) const { return name < other.name; }
    bool operator==(const User& other) const { return name == other.name; }
};

using Shares = std::map<User, double>;

double round2(double value) { return std::round(value * 100.0) / 100.0; }

// Shared validation: the split must cover exactly the participants.
void CheckCoverage(const Shares& given, const std::vector<User>& participants) {
    std::set<User> given_keys;
    for (const auto& entry : given) given_keys.insert(entry.first);
    std::set<User> expected(participants.begin(), participants.end());
    if (given_keys != expected)
        throw std::invalid_argument("split must cover all participants");
}

// Validates and computes each participant's share of an expense.
class SplitStrategy {
public:
    virtual ~SplitStrategy() = default;
    virtual Shares shares(double amount, const std::vector<User>& participants) const = 0;
};

class EqualSplit : public SplitStrategy {
public:
    Shares shares(double amount, const std::vector<User>& participants) const override {
        double share = round2(amount / static_cast<double>(participants.size()));
        Shares result;
        for (const auto& user : participants) result[user] = share;
        // Remainder fix: give the rounding residual to the first participant
        // so the shares ALWAYS sum to the expense (no 0.01 drift).
        result[participants.front()] =
            round2(amount - share * static_cast<double>(participants.size() - 1));
        return result;
    }
};

class ExactSplit : public SplitStrategy {
public:
    explicit ExactSplit(Shares amounts) : amounts_(std::move(amounts)) {}

    Shares shares(double amount, const std::vector<User>& participants) const override {
        CheckCoverage(amounts_, participants);
        double sum = 0.0;
        for (const auto& entry : amounts_) sum += entry.second;
        if (round2(sum) != round2(amount))
            throw std::invalid_argument("exact amounts must sum to the expense");
        return amounts_;
    }

private:
    Shares amounts_;
};

class PercentSplit : public SplitStrategy {
public:
    explicit PercentSplit(Shares percents) : percents_(std::move(percents)) {}

    Shares shares(double amount, const std::vector<User>& participants) const override {
        CheckCoverage(percents_, participants);
        double total = 0.0;
        for (const auto& entry : percents_) total += entry.second;
        if (round2(total) != 100.0)
            throw std::invalid_argument("percents must sum to 100");
        Shares result;
        for (const auto& entry : percents_)
            result[entry.first] = round2(amount * entry.second / 100.0);
        // Same remainder fix as EqualSplit: apply the residual to the first.
        double sum_rest = 0.0;
        for (auto it = std::next(participants.begin()); it != participants.end(); ++it)
            sum_rest += result.at(*it);
        result[participants.front()] = round2(amount - sum_rest);
        return result;
    }

private:
    Shares percents_;
};

struct Expense {
    User paid_by;
    double amount;
    Shares shares;   // user -> their share
};

class BalanceSheet {
public:
    const Expense& add_expense(const User& paid_by, double amount,
                               const SplitStrategy& strategy,
                               const std::vector<User>& participants) {
        expenses_.push_back(Expense{paid_by, amount, strategy.shares(amount, participants)});
        return expenses_.back();
    }

    // Net position per user: positive = is owed, negative = owes.
    Shares balances() const {
        Shares net;   // ordered by name -> deterministic
        for (const auto& expense : expenses_) {
            net[expense.paid_by] += expense.amount;
            for (const auto& share : expense.shares) net[share.first] -= share.second;
        }
        Shares rounded;
        for (const auto& entry : net) rounded[entry.first] = round2(entry.second);
        return rounded;
    }

    // Greedily match the biggest debtor with the biggest creditor.
    // The rounding fix in the split strategies keeps balances summing to
    // zero, so this terminates; the residual guard handles any leftover
    // cent defensively instead of looping forever.
    std::vector<std::tuple<User, User, double>> settle() const {
        std::map<User, double> net;
        for (const auto& entry : balances())
            if (std::abs(entry.second) > 0.005) net[entry.first] = entry.second;

        std::vector<std::tuple<User, User, double>> transfers;
        while (!net.empty()) {
            if (net.size() == 1) {   // only a residual cent remains
                const auto& [user, value] = *net.begin();
                if (std::abs(value) <= 0.01) break;   // not worth a transfer
                throw std::invalid_argument("unresolved balance for " + user.name);
            }
            auto debtor = std::min_element(net.begin(), net.end(),
                                           [](const auto& a, const auto& b) {
                                               return a.second < b.second;
                                           })->first;
            auto creditor = std::max_element(net.begin(), net.end(),
                                             [](const auto& a, const auto& b) {
                                                 return a.second < b.second;
                                             })->first;
            double amount = round2(std::min(-net.at(debtor), net.at(creditor)));
            transfers.emplace_back(debtor, creditor, amount);
            net[debtor] += amount;
            net[creditor] -= amount;
            std::vector<User> settled;   // collect, then erase (don't invalidate iterators)
            for (const auto& entry : net)
                if (std::abs(entry.second) <= 0.005) settled.push_back(entry.first);
            for (const auto& user : settled) net.erase(user);
        }
        return transfers;
    }

private:
    std::vector<Expense> expenses_;
};

int main() {
    User alice{"Alice"}, bob{"Bob"}, carol{"Carol"};
    BalanceSheet sheet;

    // Alice pays 90 dinner split equally among all three
    sheet.add_expense(alice, 90.0, EqualSplit{}, {alice, bob, carol});
    // Bob pays 60 cab: 40 Bob, 20 Carol (exact)
    sheet.add_expense(bob, 60.0, ExactSplit{Shares{{bob, 40.0}, {carol, 20.0}}}, {bob, carol});
    // Carol pays 200 tickets: 50% Alice, 50% Carol
    sheet.add_expense(carol, 200.0, PercentSplit{Shares{{alice, 50.0}, {carol, 50.0}}},
                      {alice, carol});

    Shares net = sheet.balances();
    assert(net.at(alice) == -40.0);   // +90 -30 (dinner) -100 (tickets)
    assert(net.at(bob) == -10.0);     // -30 (dinner) +60 -40 (cab)
    assert(net.at(carol) == 50.0);    // -30 -20 +200 -100

    auto transfers = sheet.settle();
    assert(transfers.size() == 2);
    assert(std::get<0>(transfers[0]) == alice && std::get<1>(transfers[0]) == carol &&
           std::get<2>(transfers[0]) == 40.0);
    assert(std::get<0>(transfers[1]) == bob && std::get<1>(transfers[1]) == carol &&
           std::get<2>(transfers[1]) == 10.0);

    // The non-divisible case that used to infinite-loop: 10 split 3 ways.
    // EqualSplit must give the 0.01 remainder to the first participant, so
    // shares sum exactly to 10.00 and settle() terminates.
    BalanceSheet sheet2;
    sheet2.add_expense(alice, 10.0, EqualSplit{}, {alice, bob, carol});
    double sum = 0.0;
    for (const auto& entry : sheet2.balances()) sum += entry.second;
    assert(round2(sum) == 0.0);   // balances net to zero
    auto transfers2 = sheet2.settle();
    assert(transfers2.size() == 2);
    assert(std::get<0>(transfers2[0]) == bob && std::get<1>(transfers2[0]) == alice &&
           std::get<2>(transfers2[0]) == 3.33);
    assert(std::get<0>(transfers2[1]) == carol && std::get<1>(transfers2[1]) == alice &&
           std::get<2>(transfers2[1]) == 3.33);

    bool threw = false;   // exact split not covering everyone
    try {
        sheet.add_expense(alice, 100.0, ExactSplit{Shares{{alice, 50.0}}}, {alice, bob});
    } catch (const std::invalid_argument&) {
        threw = true;
    }
    assert(threw);

    std::cout << "Splitwise self-test passed" << std::endl;
    return 0;
}
```

**Python**
```python
"""Splitwise (simplified) - expenses, shares, and debt settlement.

Split strategies are pluggable (Strategy pattern); settle() reduces all
balances to the minimum number of transfers with a greedy match of the
biggest debtor against the biggest creditor.
"""
from __future__ import annotations

import threading
from abc import ABC, abstractmethod
from dataclasses import dataclass


class User:
    def __init__(self, name: str) -> None:
        self.name = name

    def __repr__(self) -> str:          # readable prints and asserts
        return self.name


class SplitStrategy(ABC):
    """Validates and computes each participant's share of an expense."""

    @abstractmethod
    def shares(self, amount: float, participants: list[User]) -> dict[User, float]: ...


class EqualSplit(SplitStrategy):
    def shares(self, amount: float, participants: list[User]) -> dict[User, float]:
        if not participants:
            return {}
        share = round(amount / len(participants), 2)
        result = {user: share for user in participants}
        # Distribute rounding remainder to the first participant
        diff = round(amount - sum(result.values()), 2)
        if diff != 0.0:
            result[participants[0]] = round(result[participants[0]] + diff, 2)
        return result


class ExactSplit(SplitStrategy):
    def __init__(self, amounts: dict[User, float]) -> None:
        self.amounts = amounts

    def shares(self, amount: float, participants: list[User]) -> dict[User, float]:
        if set(self.amounts) != set(participants):
            raise ValueError("exact split must cover all participants")
        if round(sum(self.amounts.values()), 2) != round(amount, 2):
            raise ValueError("exact amounts must sum to the expense")
        return dict(self.amounts)


class PercentSplit(SplitStrategy):
    def __init__(self, percents: dict[User, float]) -> None:
        self.percents = percents

    def shares(self, amount: float, participants: list[User]) -> dict[User, float]:
        if set(self.percents) != set(participants):
            raise ValueError("percent split must cover all participants")
        if round(sum(self.percents.values()), 2) != 100.0:
            raise ValueError("percents must sum to 100")
        result = {u: round(amount * p / 100, 2) for u, p in self.percents.items()}
        # Distribute rounding remainder to the first participant
        diff = round(amount - sum(result.values()), 2)
        if diff != 0.0 and participants:
            result[participants[0]] = round(result[participants[0]] + diff, 2)
        return result


@dataclass
class Expense:
    paid_by: User
    amount: float
    shares: dict[User, float]           # user -> their share


class BalanceSheet:
    def __init__(self) -> None:
        self.expenses: list[Expense] = []
        self._lock = threading.Lock()

    def add_expense(self, paid_by: User, amount: float,
                    strategy: SplitStrategy, participants: list[User]) -> Expense:
        with self._lock:
            expense = Expense(paid_by, amount, strategy.shares(amount, participants))
            self.expenses.append(expense)
            return expense

    def balances(self) -> dict[User, float]:
        """Net position per user: positive = is owed, negative = owes."""
        with self._lock:
            return self._balances_unlocked()

    def _balances_unlocked(self) -> dict[User, float]:
        net: dict[User, float] = {}
        for expense in self.expenses:
            net[expense.paid_by] = net.get(expense.paid_by, 0.0) + expense.amount
            for user, share in expense.shares.items():
                net[user] = net.get(user, 0.0) - share
        return {u: round(v, 2) for u, v in net.items()}

    def settle(self) -> list[tuple[User, User, float]]:
        """Greedily match the biggest debtor with the biggest creditor.

        The rounding fix in the split strategies keeps balances summing to
        zero, so this terminates; the residual guard handles any leftover
        cent defensively instead of looping forever.
        """
        with self._lock:
            net = {u: v for u, v in self._balances_unlocked().items() if abs(v) > 0.005}
            transfers: list[tuple[User, User, float]] = []
            while net:
                if len(net) == 1:                      # only a residual cent remains
                    user, value = next(iter(net.items()))
                    if abs(value) <= 0.01:             # not worth a transfer
                        break
                    raise ValueError(f"unresolved balance {value} for {user}")
                debtor = min(net, key=net.get)      # most negative
                creditor = max(net, key=net.get)    # most positive
                amount = round(min(-net[debtor], net[creditor]), 2)
                transfers.append((debtor, creditor, amount))
                net[debtor] += amount
                net[creditor] -= amount
                for user in (debtor, creditor):
                    if abs(net[user]) <= 0.005:
                        net.pop(user)
            return transfers


if __name__ == "__main__":
    alice, bob, carol = User("Alice"), User("Bob"), User("Carol")
    sheet = BalanceSheet()

    # Alice pays 90 dinner split equally among all three
    sheet.add_expense(alice, 90.0, EqualSplit(), [alice, bob, carol])
    # Bob pays 60 cab: 40 Bob, 20 Carol (exact)
    sheet.add_expense(bob, 60.0, ExactSplit({bob: 40.0, carol: 20.0}), [bob, carol])
    # Carol pays 200 tickets: 50% Alice, 50% Carol
    sheet.add_expense(carol, 200.0, PercentSplit({alice: 50.0, carol: 50.0}),
                      [alice, carol])

    net = sheet.balances()
    assert net[alice] == -40.0           # +90 -30 (dinner) -100 (tickets)
    assert net[bob] == -10.0             # -30 (dinner) +60 -40 (cab)
    assert net[carol] == 50.0            # -30 -20 +200 -100

    transfers = sheet.settle()
    assert transfers == [(alice, carol, 40.0), (bob, carol, 10.0)]

    # The non-divisible case that used to infinite-loop: 10 split 3 ways.
    # EqualSplit must give the 0.01 remainder to the first participant, so
    # shares sum exactly to 10.00 and settle() terminates.
    sheet2 = BalanceSheet()
    sheet2.add_expense(alice, 10.0, EqualSplit(), [alice, bob, carol])
    shares = sheet2.expenses[-1].shares
    assert round(sum(shares.values()), 2) == 10.0      # 3.34 + 3.33 + 3.33
    net2 = sheet2.balances()
    assert round(sum(net2.values()), 2) == 0.0         # balances net to zero
    assert sheet2.settle() == [(bob, alice, 3.33), (carol, alice, 3.33)]

    try:                                 # exact split not covering everyone
        sheet.add_expense(alice, 100.0, ExactSplit({alice: 50.0}), [alice, bob])
        raise AssertionError("expected exact-split mismatch to fail")
    except ValueError:
        pass

    print("Splitwise self-test passed")
```

### Edge Cases & Follow-ups

| Push-back | Answer |
|---|---|
| "Is greedy settlement optimal?" | **No — and say so.** Minimum-transfer-count settlement is NP-hard (it reduces to minimum edge cover). Greedy gives ≤ n−1 transfers and is the accepted interview answer; name the exact optimum for small groups as the extension. |
| "10 split 3 ways — doesn't settle() loop forever?" | It used to, and this is the trap: naive rounding leaves a 0.01 residual, so the last user is both the only debtor and creditor. Fixed by (a) every split giving the remainder to the first participant so shares sum exactly to the amount, and (b) a `settle()` guard that drops a ≤ 0.01 residual instead of self-transferring. The 10/3 case is a regression test in both languages. |
| "Rounding drift — 100/3." | Policy (already implemented): round each share to 2dp, assign the 1-cent remainder to the first participant, so shares always sum to the amount. Say it as a policy, not a hack. |
| "Expense edited/deleted." | Recompute from `expenses` (this design) vs maintaining incremental balances (faster, must apply an inverse operation on delete). Trade-off: simplicity vs O(n) recompute. |
| "Two users, mutual debts." | Netting already collapses them — that's the point of `balances()`. Settlement never sees pairwise history. |
| "Groups." | `Group` holds users + its own `BalanceSheet`; settlement runs per group. The sheet is already group-agnostic — no changes needed to it. |
