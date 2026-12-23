# LLD Problem: Splitwise (Simplified)

> **Part of [LLD Machine Coding Problems](lld-problems.md)** — the other worked problems, the answer skeleton, and interview Q&A live there.
>
> **Prerequisites.** Strategy and composition from [OOP & Design Patterns](oop-design-patterns.md), the SOLID vocabulary in [SOLID Principles](solid-principles.md), and class-diagram notation in [UML Diagrams](uml-diagrams.md).

**Prompt**: *"Users share expenses — equally, by exact amounts, or by percent. Show each user's net balance and the minimum set of transfers that clears all debt."*

## Clarifying Questions

Before touching classes, pin down the spec. Two minutes of questions decide where split validation lives, how rounding is reconciled, and how exact "minimum" settlement needs to be. The four areas to cover: **core actions, error handling, boundaries, future extensions.**

> **You:** "Which split modes are in scope, and what does each mode take as input?"
>
> **Interviewer:** "Equal, exact amounts, and percents. The split must cover exactly the participants; exact amounts must sum to the expense, and percents must sum to 100."
>
> *Takeaway: The mode set is closed, and each mode carries its own validation. That is a Strategy seam, not an `if/elif` ladder in `BalanceSheet`.*

> **You:** "Who is in `participants`? Must the payer be one of them, and can one user both pay and owe in the same expense?"
>
> **Interviewer:** "Participants is whoever shares the cost; the payer does not have to be on that list. A user can pay and owe in the same expense — net their position."
>
> *Takeaway: `Expense` stores the payer and the shares separately. `balances()` credits the payer the full amount and debits every share, so one user can sit on both sides at once.*

> **You:** "How should rounding work when the amount does not divide evenly — say 10 split three ways?"
>
> **Interviewer:** "Round each share to two decimals and make the shares add up to the expense. Pick a deterministic rule and state it."
>
> *Takeaway: Round to cents, then give the residual to the first participant. That one policy keeps balances summing to zero and keeps `settle()` out of a self-transfer loop.*

> **You:** "The prompt asks for a minimum set of transfers. How exact does 'minimum' need to be?"
>
> **Interviewer:** "Short and always terminating is what matters. Greedy is fine; the true minimum-count problem is NP-hard, so don't burn the round proving optimality."
>
> *Takeaway: Name the NP-hardness, implement greedy biggest-debtor/biggest-creditor (≤ n−1 transfers), and defend termination with the residual guard.*

> **You:** "Can expenses be edited or deleted? Are groups, comments, or actual payments in scope?"
>
> **Interviewer:** "Add-only ledger for now; `settle()` returns transfer instructions and does not execute them. Groups are out of scope, but keep the sheet easy to put inside one."
>
> *Takeaway: Recompute balances from the ledger every time; a group later is a wrapper around its own `BalanceSheet`, not a change to the sheet.*

> **You:** "Can one request add an expense while another reads `balances()` or runs `settle()`?"
>
> **Interviewer:** "Yes — a reader must never see a half-added expense, and a settlement plan must correspond to one consistent ledger state."
>
> *Takeaway: Serialize each public operation on the sheet with one lock. The Python code does this; the C++ twin does not, and the Concurrency section calls that out.*

> **You:** "What are the money and identity assumptions — one currency, two-decimal amounts, real user accounts?"
>
> **Interviewer:** "Single currency, amounts to the cent, users are just names. No auth and no currency conversion."
>
> *Takeaway: `float`/`double` with two-decimal rounding is the simplification. Integer cents are the production hardening, not the interview baseline.*

## Final Requirements

| In scope | Out of scope (say so out loud) |
|---|---|
| Add-only expense ledger: `add_expense(paid_by, amount, strategy, participants)` records payer, amount, and computed shares, and returns the `Expense` | Actual bank transfers or payment execution — `settle()` returns `(debtor, creditor, amount)` instructions only |
| Split modes EQUAL, EXACT, PERCENT; each validates coverage and totals (exact sums to the amount, percent sums to 100) | Groups, comments, activity feed |
| `balances()`: net per user, positive = is owed, negative = owes, recomputed from the ledger | Editing or deleting expenses; persistence |
| Shares reconciled to the expense: round to cents, residual to the first participant | Multi-currency, currency conversion, FX |
| `settle()`: greedy biggest-debtor / biggest-creditor; ≤ n−1 transfers; terminates; a lone residual ≤ 0.01 is dropped | Provably minimum transfer count (NP-hard; greedy is the agreed trade-off) |
| Single-process, in-memory ledger; Python `BalanceSheet` protected by one sheet-level lock | C++ twin thread safety (the C++ sheet has no mutex; see Concurrency); multi-process or distributed settlement |

**Edge cases to name up front**:

- A split that does not cover exactly the participants; an exact split that does not sum to the amount; a percent split that does not sum to 100.
- 10 split three ways: 3.33 × 3 = 9.99, a 0.01 residual, and the self-transfer loop it used to cause in `settle()`.
- A user who both pays and owes in the same expense; a payer outside the participant list; a user whose net position is zero.
- A lone residual cent in `settle()` (dropped when ≤ 0.01); a lone balance above that (raises, because it cannot be cleared).
- Empty participants: Python `EqualSplit` returns `{}`; the C++ `EqualSplit` assumes a non-empty vector and calls `front()`.
- Sub-cent amounts are outside the money model: shares are reconciled to cents, so a sub-cent input can leave a residual cent that the guard drops (or flags if larger), not an exact ledger.

## Core Entities and Relationships

Scan the requirements for nouns that own state or enforce a rule:

- **User** — an identity and a display name. It holds no mutable state beyond `name`, but it is the key every share and balance is indexed by. In Python a `User` is keyed by object identity (the self-test reuses the same instances); in C++ `operator<` and `operator==` compare `name`, so two `User{"Alice"}` values are the same key. **Value object; promote it only to carry an id or email later.**
- **Expense** — one payment record: `paid_by`, `amount`, and the computed `shares` (user → share). It owns the frozen output of the split so `balances()` and `settle()` never re-run a strategy. **Clear entity.**
- **SplitStrategy** — the policy that validates and computes shares, with three implementations: `EqualSplit`, `ExactSplit`, `PercentSplit`. The mode is the object's class, not a string field; `BalanceSheet` depends only on `shares(amount, participants)`. **Clear entity (Strategy).**
- **BalanceSheet** — the aggregate root. It owns the add-only `expenses` ledger (and the Python `_lock`), records expenses, nets balances, and produces settlement instructions. **Clear entity.**
- **Transfer** — `settle()` returns `(debtor, creditor, amount)` tuples, not objects. That is enough while a transfer has no id or status; promote it to a `Transfer` record when you need idempotency or audit. **Value, not an entity.**
- **Group** — out of scope. If asked, it owns members and its own `BalanceSheet`; the sheet is already group-agnostic. **Not promoted now.**

| Entity | Responsibility |
|---|---|
| **BalanceSheet** | Owns the ledger and the Python lock; `add_expense` validates and records, `balances` nets, `settle` emits transfers. |
| **Expense** | Immutable-by-convention record of one payment: payer, amount, shares. |
| **SplitStrategy** | Abstract seam: `shares(amount, participants)` validates coverage and totals, allocates, and reconciles the cent. |
| **EqualSplit / ExactSplit / PercentSplit** | The three modes: equal division with residual to first; configured exact amounts; configured percentages with residual to first. |
| **User** | Identity key and display name. |
| **Transfer** | A `(debtor, creditor, amount)` tuple: the output value of `settle()`. |
| **Group** | Future wrapper: members plus their own `BalanceSheet`; no change to the sheet. |

**Why is `Expense` a record when the strategy could recompute shares?** Because a strategy holds configuration (the exact map or the percent map) and validation must happen once, against the participants of that expense. Recomputing later would need the original participants and configuration, or would let an invalid split slip into the ledger. Storing the computed shares makes `balances()` and `settle()` pure arithmetic over a consistent ledger, and it gives tests a place to inspect the split (`sheet2.expenses[-1].shares` in the Python self-test; `add_expense` returns the `const Expense&` in C++).

**Why not key everything by raw name strings?** Because the maps need a stable identity key, and the twins already differ: C++ compares `User` by name, while Python keys by object identity. The self-test passes the same `User` objects throughout, so both agree; a production system would key by an immutable user id and keep the name display-only. Wrapping identity in `User` keeps that change out of the balance math.

## Class Design

Nouns: *user, expense, split strategy, balance sheet, transfer*. Verbs: *add, share, balance, settle*. Three decisions to narrate:

1. **Split modes are Strategies that validate and compute shares.** `SplitStrategy.shares(amount, participants)` is the seam. Each mode checks coverage and totals, applies the cent policy, and returns the map; `BalanceSheet` never branches on the mode. A new mode is a new subclass, and `ExactSplit` and `PercentSplit` keep their configuration while `EqualSplit` is stateless. The returned map is stored on `Expense`, so neither balance computation nor settlement ever re-runs the policy.
2. **Settlement operates on net balances, not pairwise debts.** `balances()` credits each payer and debits each share, so mutual debts collapse before `settle()` runs and each user has exactly one net position. `settle()` then matches the biggest debtor with the biggest creditor until the vector clears. That is why no "who owes whom" matrix exists, why the net vector is the only input settlement needs, and why greedy lands within n−1 transfers. It is not guaranteed optimal: minimum-count settlement is NP-hard, and you should say so.
3. **Rounding is a correctness issue, not cosmetics.** `10.00 / 3` rounds to 3.33 each, and 3.33 × 3 = 9.99. A 0.01 residual leaves balances summing to 0.01, and the last user ends up as both the only debtor and the only creditor; the old loop matched them to themselves and never terminated. The fix has two layers: every split gives the rounding residual to the first participant so shares sum to the expense, and `settle()` drops a lone residual ≤ 0.01 (raising if a larger lone balance cannot be cleared). Say this unprompted — it is the classic machine-coding trap, and 10/3 is a regression test in both languages.

### Bad Solution: A Mode Flag and an `if/elif` Ladder in `BalanceSheet`

A first draft often adds a `mode` argument to `add_expense` and branches inside the aggregate:

```python
def add_expense(self, paid_by, amount, mode, participants, config=None):
    if mode == "EQUAL":
        shares = {u: round(amount / len(participants), 2) for u in participants}
    elif mode == "EXACT":
        if set(config) != set(participants):
            raise ValueError("exact split must cover all participants")
        if round(sum(config.values()), 2) != round(amount, 2):
            raise ValueError("exact amounts must sum to the expense")
        shares = dict(config)
    elif mode == "PERCENT":
        ...
    self.expenses.append(Expense(paid_by, amount, shares))
```

It works for the happy path, but every mode's rules now live in `BalanceSheet`, which already owns the ledger, netting, and settlement. Adding a mode edits the aggregate; a mode's rounding fix cannot be tested in isolation; and the `EQUAL` branch above is missing the residual reconciliation entirely (more on that below). A `SplitType` enum would make the closed set explicit, but the ladder would still sit in the wrong class.

### Great Solution: Three Split Strategies Behind One Interface

Move each mode's validation, allocation, and cent reconciliation into its own `SplitStrategy` subclass. Then `add_expense` shrinks to one call and one append, and `BalanceSheet` never learns what a split mode is:

```python
def add_expense(self, paid_by, amount, strategy, participants):
    with self._lock:
        expense = Expense(paid_by, amount, strategy.shares(amount, participants))
        self.expenses.append(expense)
        return expense
```

`ExactSplit` and `PercentSplit` hold their configured maps; `EqualSplit` is stateless. The mode is the strategy object at the call site, so "now add a weighted split" is a new subclass and a new constructor call, with no edit to `BalanceSheet` or `Expense`. The lock is part of the same critical section: `strategy.shares(...)` validates before the append, so a rejected split leaves no partial expense behind (the Concurrency section comes back to this). The downside is one strategy object per `add_expense` call; the strategies are cheap and the seam is worth it.

### Bad Solution: Round Each Share Independently and Let `settle()` Sort It Out

Independent rounding is the other classic first draft: give each participant `round(amount / n, 2)` and stop there. For 10 split three ways, 3.33 × 3 = 9.99. Balances become Alice +6.67, Bob −3.33, Carol −3.33, summing to +0.01. After two transfers of 3.33, Alice is the only user left with +0.01. A lone user is simultaneously the only debtor and the only creditor, so a greedy step with no residual guard can match Alice to herself and loop forever. Even ignoring termination, the ledger is wrong: the shares do not add up to the expense.

### Great Solution: Reconcile the Remainder in the Split, Guard the Loop

Two layers, both in the code. First, each split hands the residual to the first participant: `diff = round(amount - sum(result.values()), 2)`, then `result[participants[0]] = round(result[participants[0]] + diff, 2)`. 10 split three ways becomes 3.34 / 3.33 / 3.33, so shares sum to 10.00 and balances sum to zero. Second, `settle()` refuses to trust the first layer blindly: if exactly one user remains with a balance ≤ 0.01, it stops; if a larger lone balance remains, it raises. The split fix makes the common case exact; the guard turns any future residual into a clean stop or a loud failure instead of a self-transfer loop. The 10/3 regression test exercises the split-side fix: Python asserts the shares sum to 10.00, both twins assert balances net to zero and the two 3.33 transfers, and the guard is the second line of defense for residual cases the test does not construct.

```mermaid
classDiagram
    class SplitStrategy {
        <<abstract>>
        +shares(amount, participants)* Dict
    }
    class EqualSplit {
        +shares(amount, participants) Dict
    }
    class ExactSplit {
        -amounts: Dict
        +shares(amount, participants) Dict
    }
    class PercentSplit {
        -percents: Dict
        +shares(amount, participants) Dict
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
        -expenses: List~Expense~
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

## Implementation

`BalanceSheet` and the three split strategies carry the design. The three mechanisms to read closely are split validation and cent reconciliation, netting the ledger into balances, and greedy settlement with its residual guard. The complete runnable files live at `lld/splitwise.py` and `lld/splitwise.cpp`; their full listings are in [Appendix: Full Runnable Source](#appendix-full-runnable-source). Every excerpt below is taken from those files, with comments trimmed to the ones that teach; the exact listings are in the appendix.

### Split: validate coverage, reconcile the cent

`shares(amount, participants)` is the contract every mode implements, and `BalanceSheet.add_expense` calls it once before appending the resulting `Expense`; in Python the whole step is inside the sheet's lock. Each mode owns its checks. `ExactSplit` first rejects a map whose keys are not exactly the participants, then rejects an amount total that does not equal the expense at cent precision (`round2(sum) != round2(amount)`), and returns a copy of its configured map. `PercentSplit` applies the same coverage check, rejects a total other than 100, converts each percentage into a rounded share, and — like `EqualSplit` — hands the residual to `participants[0]`. In C++ that last step is explicit: it sums the other participants' shares into `sum_rest` and sets the first participant's share to `round2(amount - sum_rest)`. The Python version computes the same residual from the rounded map. `EqualSplit` has no configured input to validate; it divides to the cent, gives everyone that share, then adds the difference to the first participant.

The shared rule is: **validate against the participants and the total, then reconcile the cent**. The configured maps live in the constructors (`self.amounts`, `self.percents` in Python; `amounts_`, `percents_` in C++), which are in the appendix. Error messages follow the same split: Python names the mode (`exact split must cover all participants`, `percent split must cover all participants`), while C++ throws `split must cover all participants` from the shared `CheckCoverage` helper for both. The amount and percent sum messages match across the twins. The Python `EqualSplit` returns `{}` for an empty participant list; the C++ `EqualSplit` assumes at least one participant and calls `participants.front()`.

**Python**

```python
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
```

**C++**

```cpp
class EqualSplit : public SplitStrategy {
public:
    Shares shares(double amount, const std::vector<User>& participants) const override {
        double share = round2(amount / static_cast<double>(participants.size()));
        Shares result;
        for (const auto& user : participants) result[user] = share;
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
```

### Netting: `balances()` folds the ledger

`balances()` is where pairwise history disappears. It starts an empty map, adds each expense's full amount to its payer, subtracts every share from its owner, and rounds every resulting net to two decimals. The output is one signed number per user: positive means the user is owed, negative means the user owes. Because the method recomputes from `expenses` on every call, there is no cache to invalidate; adding an expense is the only mutation.

The Python method takes the sheet lock and delegates to `_balances_unlocked`, which exists because `threading.Lock` is not reentrant and `settle()` needs the same fold while already holding the lock. The C++ twin has no lock, so `balances()` is simply a const fold over `expenses_`; its `std::map` orders users by name, which makes tie-breaking deterministic. Python's dict preserves first-seen order instead, so the self-test's Alice/Bob/Carol ordering comes from the order they appear in the ledger.

**Python**

```python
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
```

**C++**

```cpp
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
```

### Settlement: greedy matching and the residual guard

`settle()` consumes only the net vector. It filters out entries within half a cent (`abs(v) <= 0.005`; values are already two-decimal, so this drops zero balances), then repeatedly pairs the most negative user (debtor) with the most positive user (creditor): transfer `min(-debtor, creditor)` rounded to cents; add it to the debtor and subtract it from the creditor; remove every user whose balance is now within half a cent of zero.

Each transfer zeroes at least one participant (often both), so with m users holding nonzero balances the loop emits at most m−1 transfers, hence ≤ n−1 for n users. That is the bound to quote; it is not "minimum". Greedy can be non-optimal, and minimum-count settlement is NP-hard (it contains partition/subset-sum), so the prompt's "minimum" is the goal, not a promise the code keeps. The Python module docstring calls this "the minimum number of transfers"; treat that as a label to push back on rather than a guarantee.

Two details keep the loop safe. First, `len(net) == 1` is handled before min/max: a lone balance ≤ 0.01 is dropped (nothing meaningful to transfer), and a lone balance larger than that raises (`ValueError` in Python, `std::invalid_argument` in C++). Without that branch, the lone user is both the biggest debtor and the biggest creditor; `min(-v, v)` is negative, the transfer targets the same user, and the balance is unchanged, so the loop never empties. Second, the splits' residual-to-first policy means valid two-decimal ledgers sum to zero, so the lone-user branch should not be reached at all; it is a guard for bad or sub-cent input, not part of the happy path. The Python version calls `_balances_unlocked` and holds the lock for the whole loop; the C++ version calls `balances()` (no lock to re-enter) and collects zeroed users before erasing them, so the map iterators stay valid.

**Python**

```python
    def settle(self) -> list[tuple[User, User, float]]:
        with self._lock:
            net = {u: v for u, v in self._balances_unlocked().items() if abs(v) > 0.005}
            transfers: list[tuple[User, User, float]] = []
            while net:
                if len(net) == 1:                      # only a residual cent remains
                    user, value = next(iter(net.items()))
                    if abs(value) <= 0.01:             # residual guard: not worth a transfer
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
```

**C++**

```cpp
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
```

## Walkthrough: Alice, Bob, and Carol

Walk through the self-test scenario out loud; it catches logic bugs before the interviewer does. The ledger has three expenses, one per split mode:

| # | Expense | Participants | Shares (Alice / Bob / Carol) | Net effect (Alice / Bob / Carol) |
|---|---|---|---|---|
| 1 | Alice pays 90 for dinner, `EqualSplit()` | Alice, Bob, Carol | 30 / 30 / 30 | Alice +90 − 30 = +60; Bob −30; Carol −30 |
| 2 | Bob pays 60 for a cab, `ExactSplit({Bob: 40, Carol: 20})` | Bob, Carol | — / 40 / 20 | Bob +60 − 40 = +20; Carol −20 |
| 3 | Carol pays 200 for tickets, `PercentSplit({Alice: 50, Carol: 50})` | Alice, Carol | 100 / — / 100 | Alice −100; Carol +200 − 100 = +100 |

After all three expenses, `balances()` folds those effects into one signed position per user:

| User | Dinner | Cab | Tickets | Net | Meaning |
|---|---|---|---|---|---|
| Alice | +60 | 0 | −100 | **−40** | owes 40 |
| Bob | −30 | +20 | 0 | **−10** | owes 10 |
| Carol | −30 | −20 | +100 | **+50** | is owed 50 |

The net vector sums to 0, and `settle()` clears it in two transfers:

| Step | Net vector (Alice, Bob, Carol) | Biggest debtor | Biggest creditor | Transfer |
|---|---|---|---|---|
| Start | −40, −10, +50 | Alice (−40) | Carol (+50) | 40 from Alice to Carol |
| After 1 | 0, −10, +10 | Bob (−10) | Carol (+10) | 10 from Bob to Carol |
| After 2 | 0, 0, 0 | — | — | done |

The self-test asserts `balances()` gives Alice −40, Bob −10, Carol +50 and `settle()` returns exactly `[(Alice, Carol, 40), (Bob, Carol, 10)]`; the C++ test asserts the same values and order.

**Now the trap: 10 split three ways.** Alice pays 10 equally for Alice, Bob, and Carol.

| Stage | Calculation | Result |
|---|---|---|
| Raw equal share | `round(10 / 3, 2)` in Python, `round2(10 / 3)` in C++ | 3.33 each, which would total 9.99 |
| Residual to first | `10.00 − 3.33 × 2 = 3.34` for Alice; Bob and Carol stay 3.33 | shares: Alice 3.34, Bob 3.33, Carol 3.33; sum 10.00 |
| `balances()` | Alice paid 10 and owes 3.34; Bob and Carol each owe 3.33 | Alice +6.66, Bob −3.33, Carol −3.33; sum 0 |
| `settle()` step 1 | Bob (−3.33) is the most negative; Alice (+6.66) is the most positive | transfer 3.33 from Bob to Alice; Alice +3.33, Bob 0, Carol −3.33 |
| `settle()` step 2 | Carol (−3.33) vs Alice (+3.33) | transfer 3.33 from Carol to Alice; all zero |

So the result is `[(Bob, Alice, 3.33), (Carol, Alice, 3.33)]`, with no residual and no self-transfer. Bob is chosen before Carol on the tie because Bob appears first in the ledger (Python dict order) and first by name (C++ `std::map` order). If Carol were inserted first in Python, the tie would resolve to Carol and the transfer order would flip; the C++ order is always name-sorted.

**What this trace makes visible**:

- **Netting collapses history.** The cab has Bob as both payer and participant: +60 − 40 = +20. `balances()` never builds a "who owes whom" edge list; it folds every expense into one number per user, and settlement sees only that vector.
- **The residual has a home.** The 10/3 case is why the first participant gets 3.34. Without that reconciliation, shares sum to 9.99 and the ledger is 0.01 short; with it, shares sum to the amount and `settle()` clears in two transfers.
- **The bound is ≤ n−1, not "minimum".** This three-user example happens to hit the bound (2 transfers). Greedy is not always optimal; the Follow-up section's five-user vector shows greedy using 4 transfers where 3 suffice.
- **Order is deterministic within each language.** Alice, Bob, Carol; Bob before Carol on the 10/3 tie. The tests can assert exact transfer lists because the scenario's dict/map order is fixed, not because the settlement is unique.

## Correctness and Concurrency

### Edge-case checklist

Present this out loud while implementing:

1. **Validate before recording.** `add_expense` calls `strategy.shares(amount, participants)` and only then appends the `Expense`; a rejected split raises and leaves the ledger untouched. In Python this whole step is inside the lock.
2. **Coverage is exact set equality.** `ExactSplit` and `PercentSplit` reject a map whose keys are not exactly the participants; a missing participant or an extra one both raise. In C++ the shared `CheckCoverage` compares `std::set` keys; in Python each mode does `set(...) != set(participants)`.
3. **Validate totals at cent precision.** Exact checks `round2(sum) != round2(amount)`; percent checks `round2(sum) != 100.0`. Compare rounded money, not raw floats.
4. **Reconcile the residual in the split.** `EqualSplit` and `PercentSplit` assign the difference between the amount and the rounded share total to `participants[0]`, so a two-decimal expense's shares sum to it; `ExactSplit` returns its configured amounts only after the sum check. `ExactSplit` validates at cent precision, so a sub-cent amount can leave a residual; that is outside the two-decimal money model.
5. **Prove progress.** Each transfer zeroes the smaller of the two matched balances, so at least one user is removed every iteration. Starting with m nonzero users, that caps the output at m−1 ≤ n−1 transfers and guarantees the `while` loop ends. Remove zeroed users in the same iteration, and in C++ collect the keys before erasing so the map iterators stay valid.
6. **Handle the lone user before min/max.** With one entry left, `abs(value) <= 0.01` is dropped and anything larger raises. This is the residual guard that prevents a user from being matched to themselves. For normal two-decimal ledgers it is never reached, because the split reconciliation makes balances sum to zero; it catches sub-cent or otherwise inconsistent input.
7. **Drop zero balances before matching.** `settle()` keeps only entries with `abs(v) > 0.005`; with two-decimal values that means dropping 0.00, so no zero-value transfer is emitted and a user whose net is zero never enters the loop.
8. **Keep tie-breaking and rounding deterministic across the twins.** Python's `min`/`max` use dict insertion order and its `round` is half-to-even; C++ uses a name-sorted `std::map` and `std::round` (half away from zero). Both self-tests have Alice, Bob, Carol order and cent-exact values, so the asserted results match; do not assume the same tie-break or half-cent behavior if you reorder users or feed sub-cent amounts.
9. **Mind identity and empty-input differences.** Python keys `User` by object identity and returns `{}` from `EqualSplit` for an empty participant list; C++ compares `User` by name and its `EqualSplit` assumes a non-empty vector. The self-test passes the same `User` objects throughout.
10. **Treat the ledger and returned records as read-only.** Python exposes `expenses` and the `Expense` dataclass is mutable; C++'s `add_expense` returns a `const Expense&` into `expenses_` that a later `push_back` can invalidate once the vector grows. The lock covers the sheet's methods only; it does not defend against callers mutating ledger state directly. A production API would return a copy or an id and keep `expenses` private.

### Concurrency

Check the implementation before making a thread-safety claim. The Python `BalanceSheet` holds one `threading.Lock` and takes it in `add_expense`, `balances()`, and `settle()`; the C++ `BalanceSheet` in `lld/splitwise.cpp` has no mutex, so the C++ twin is not thread-safe. Neither self-test starts a second thread.

What the Python lock protects:

- **`add_expense`:** `strategy.shares(...)` validation and `self.expenses.append(...)` happen in one critical section, so an expense is either fully validated and recorded or it raises and nothing is appended. A slow custom strategy would hold the lock while it runs; the three built-in modes do constant work.
- **`balances()`:** the fold over `expenses` runs under the lock and returns a new dict; a reader cannot observe a half-appended expense or a stale cached balance, because there is no cache.
- **`settle()`:** the lock is held for the whole greedy loop, so the transfer plan is computed from one consistent ledger snapshot and no expense can be added mid-settlement. The `_balances_unlocked` helper exists because `threading.Lock` is non-reentrant: `settle()` already holds the lock and cannot call the public `balances()`.

Why one sheet-level lock? A user's net position is a sum across every expense, so you cannot safely lock per user; a per-expense lock would not protect the fold; the aggregate that owns the ledger is the natural lock. The critical section is short for `add_expense` and `balances()`, but `settle()` is O(n²) in the worst case (each iteration scans for min and max) and holds the lock for its whole duration. If settlement ran on a large ledger with concurrent writers, snapshot `balances()` under the lock and run the greedy pass outside it — the transfer plan is a pure function of the snapshot. As written, the whole method is under the lock. An `RLock` would let `settle()` call `balances()`, but the explicit unlocked helper makes the locking assumption visible.

The lock covers only the sheet's methods. Python exposes `self.expenses` and returns a mutable `Expense`/share dict; C++ returns a `const Expense&` from `add_expense`, and that reference is invalidated by the next `push_back` once the vector grows. Callers must treat recorded expenses as read-only.

The C++ twin needs a facade before it can make the same claim:

- a `std::mutex` owned by the sheet (or a wrapper), locked in `add_expense`, `balances()`, and `settle()`;
- `add_expense` returning `Expense` by value (or an id) rather than `const Expense&`, since a reference escapes the lock and can dangle after the next append;
- `settle()` either taking a snapshot of `balances()` and running greedy after unlocking, or calling a private unlocked fold helper so it does not deadlock on a non-recursive mutex;
- the same read-only convention for returned data.

State the invariant plainly: every recorded `Expense` was validated before it was appended, and its shares were reconciled to its amount at cent precision (for two-decimal money); `balances()` and `settle()` observe a consistent ledger. The split strategies establish the sum invariant; the Python lock enforces the consistent-ledger half. The C++ twin has the split invariant but no concurrency guarantee.

## Extensibility

These are the common follow-ups; explain how the classes adapt, don't necessarily code them.

1. **"Now support editing or deleting an expense."** The ledger is the source of truth: remove the record (or replace it with a newly validated `Expense`) and `balances()`/`settle()` recompute from what remains. The current `Expense` has no id, so an edit either addresses a list position or adds an `expense_id` and a map from id to record. Trade-off: recompute is O(expenses + shares) per read; incremental net balances would make reads O(1) but need an inverse operation on delete/edit and could drift from the ledger. Keep the fold unless reads dominate.
2. **"Add groups."** Give each `Group` its own `BalanceSheet` and have `add_expense` target the group's sheet; `balances()` and `settle()` run per group. No change to `Expense` or the strategies. Trade-off: a user can belong to several groups, so there is no single global net unless you combine sheets; cross-group netting is a separate policy, not a change to the sheet.
3. **"Add a fourth split mode (shares or weights, itemized, custom)."** Write a new `SplitStrategy` subclass implementing `shares(amount, participants)`; reuse the coverage/sum/residual pattern. `BalanceSheet` and `Expense` do not change. If modes must cross an API boundary, add a `SplitType` enum and a factory that maps a tag plus config to the subclass; today the strategy object *is* the mode, so there is nothing to serialize. Trade-off: the enum/factory adds a switch at the boundary, but it keeps the policy code in one class per mode.
4. **"Switch to integer cents."** Replace `float`/`double` with `int`/`long long` minor units. `round2` disappears, the residual is computed in cents, and exact/percent totals compare as integers; the cent invariant stops depending on binary floating point. Trade-off: every amount in the API and the percent calculation changes type (`amount_cents * pct / 100` still needs a rounding rule); in exchange, the lone-residual guard becomes a true "should never fire" invariant check.
5. **"Multi-currency."** Make money a `Money` value object (minor units + currency) and either keep one `BalanceSheet` per currency or apply an explicit FX policy when netting. Trade-off: FX needs a rate and a timestamp; mixing currencies in one net vector is meaningless. If the strategies work on the amount type while the sheet carries the currency context, the policy classes stay currency-agnostic.
6. **"Optimal settlement."** Greedy is ≤ n−1 but not always minimum; the exact minimum is NP-hard (partition/subset-sum). For small groups, search over zero-sum partitions: a zero-sum group of s users can settle in at most s−1 transfers, so for m users with nonzero balances the minimum count is m minus the largest number of disjoint zero-sum groups; bitmask DP or backtracking is practical for small m (roughly 15–20 users). For larger groups, keep greedy and state the approximation. Trade-off: exponential exactness vs fast, predictable greedy.
7. **"Make settlement a service."** The Python lock is process-local and the C++ twin has none. Persist the ledger (or materialized balances) in a database; compute balances from a consistent read; give each settlement a settlement id so retries are idempotent. The arithmetic is a pure function of the net vector, so it moves behind an API unchanged; what replaces the lock is a transaction. Trade-off: the database buys durability and concurrency at the cost of a network round trip and eventual-consistency choices for reads.

## What's Expected at Each Level

- **Junior** — model `User`, `Expense`, and `BalanceSheet`; implement equal splitting and a correct `balances()`; settle the debts somehow (even a simple pairwise pass) and handle the zero-balance case. A demo that records three expenses and prints who owes whom is the bar; naive rounding is common at this level and the 10/3 probe is where the interviewer pushes.
- **Mid-level** — all three split modes behind one interface with real validation (coverage, exact sum to the amount, percent sum to 100); the residual-to-first policy so shares sum to the expense; `balances()` recomputed from the ledger and netted per user; greedy settlement on the net vector that filters zeros, terminates, and removes cleared users; the 10/3 case and invalid splits covered by tests; raise on bad input instead of returning a sentinel. A sheet-level lock (or at least a clear concurrency answer) puts the answer above the baseline.
- **Senior** — lead with the clarifying questions that shape the design: two-decimal single-currency money, add-only ledger, greedy vs minimum, per-sheet concurrency. Say unprompted that minimum-count settlement is NP-hard and that greedy's guarantee is ≤ n−1, not optimality; treat rounding as a correctness invariant (residual to first plus a lone-residual guard, with 10/3 as the regression) rather than a cosmetic; explain which layer owns validation and why the split is frozen on `Expense`; be precise about locking: the Python sheet has one non-reentrant lock covering add/read/settle and an unlocked helper for the already-locked path, while the C++ twin has none and would need a facade that returns records by value and snapshots or unlocks around settlement; name the next costs (edit/delete needs ids, groups are wrappers, integer cents remove float risk) before the interviewer does.

## Follow-up Questions and Pushback

| Push-back | Answer |
|---|---|
| "Is greedy settlement optimal?" | No, and say so. Minimum-transfer settlement is NP-hard (it contains partition/subset-sum), while greedy gives a valid settlement with ≤ n−1 transfers and is the accepted interview answer. Counterexample on the net vector A −5, B +3, C +2, D −4, E +4 (name order): greedy emits 4 transfers (e.g., A→E 4, D→B 3, A→C 1, D→C 1), while the optimum is 3 (A→B 3, A→C 2, D→E 4). |
| "10 split 3 ways — doesn't `settle()` loop forever?" | It used to. Naive rounding gives 3.33 × 3 = 9.99, so balances sum to 0.01 and a lone +0.01 user is both the only debtor and the only creditor; the old loop self-transferred forever. Two fixes: (a) give the residual to the first participant (3.34 / 3.33 / 3.33), and (b) the guard drops a lone residual ≤ 0.01 and raises on anything larger. 10/3 is a regression test in both languages. |
| "Rounding drift — 100/3." | Policy: round each share to 2dp and give the residual to the first participant, so shares sum to the amount. 100 split equally is 33.34 / 33.33 / 33.33; 10 split equally is 3.34 / 3.33 / 3.33. State it as a policy, not a hack: it is what keeps balances summing to zero and `settle()` terminating. |
| "Expense edited or deleted." | This design recomputes from `expenses`, so remove or replace the record and balances follow. Trade-off: O(ledger) per read vs incremental balances that need an inverse operation and can drift. `Expense` has no id today; edits need one or list-position addressing. |
| "Two users, mutual debts." | Netting collapses them in `balances()`: if Alice paid 50 for Bob and Bob paid 50 for Alice, both net to 0 and `settle()` returns an empty list. Settlement never sees pairwise history, only the net vector. |
| "Groups." | A `Group` holds members plus its own `BalanceSheet`; settlement runs per group. The sheet is group-agnostic, so `Expense`, the strategies, and `BalanceSheet` do not change. Cross-group netting would need a combined view. |
| "Is `settle()` thread-safe? Two requests at once." | Python: yes for the sheet's public methods — one `threading.Lock` covers `add_expense`, `balances()`, and the whole of `settle()`, and `_balances_unlocked` serves the already-locked path because the lock is non-reentrant. C++: no — `lld/splitwise.cpp` has no mutex; a thread-safe facade needs a mutex, `add_expense` returning by value (not a `const Expense&`), and a snapshot or unlocked helper for `settle()`. Neither self-test runs threads. |
| "Does greedy always use n−1 transfers?" | No — at most n−1. Every iteration removes at least one user whose balance hits zero at cent precision, and it often removes both; the output can be shorter. The exact minimum is a different, NP-hard problem. |
| "Floats for money?" | The twins use `float`/`double` and round to cents (`round(x, 2)` in Python; `round2` = `std::round(x * 100) / 100` in C++). For two-decimal inputs the cent policy keeps shares reconciled to the expense. Integer cents remove binary floating-point rounding and are the production hardening; note the primitives tie-break differently (Python half-to-even, C++ half-away-from-zero), which is one more reason to keep amounts at cents. |
| "Bad input? Exact sum off, percents not 100, missing participant?" | All raise (`ValueError` in Python, `std::invalid_argument` in C++) inside `strategy.shares(...)`, before the expense is appended; the ledger never holds a partial or invalid expense. Python's coverage messages name the mode; C++ throws `split must cover all participants` from the shared helper. Among the invalid-input cases, the self-test exercises only the exact-coverage mismatch. |

## Appendix: Full Runnable Source

The complete runnable files are `lld/splitwise.py` and `lld/splitwise.cpp`. Run `python3 lld/splitwise.py`; compile the C++ twin with `g++ -std=c++17 -O2 -o splitwise lld/splitwise.cpp` and run `./splitwise`. Both self-tests print `Splitwise self-test passed`. The listings below are the exact bytes of those files, Python first, C++ second.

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
