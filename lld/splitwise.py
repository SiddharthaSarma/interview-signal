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
