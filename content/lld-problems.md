# LLD Machine Coding Problems

## Table of Contents
1. [How the LLD Round Works](#how-the-lld-round-works)
2. [The LLD Answer Skeleton](#the-lld-answer-skeleton)
3. [Worked Problems](#worked-problems)
4. [Rapid-Fire Sketches](#rapid-fire-sketches)
5. [Interview Questions](#interview-questions)
6. [Cheat Sheet](#cheat-sheet)

---

> **📐 Prerequisites**: This guide is the "apply it" layer. Theory lives in **[OOP & Design Patterns](oop-design-patterns.md)** and **[SOLID Principles](solid-principles.md)**; class-diagram notation in **[UML Diagrams](uml-diagrams.md)**.
>
> **🔗 Already covered elsewhere**: LRU Cache (doubly linked list + hash map) is worked out in **[Linked Lists](linked-lists.md)** (Pattern 4), and eviction-policy trade-offs in **[Caching](hld-caching.md)** — so it is intentionally *not* duplicated here.

## How the LLD Round Works

The LLD (a.k.a. machine coding / object-oriented design) round gives you a small product prompt — *"design a parking lot"*, *"build a rate limiter"*, *"make Splitwise"* — and 45–90 minutes to produce **running, testable code** plus a narrated design. Where HLD asks *what components exist* ([HLD vs LLD](hld-fundamentals.md)), LLD asks *what classes, who owns what state, which method calls which*.

| Interviewer signal | What it means in practice |
|---|---|
| **Requirements first** | Candidates who start coding in minute one fail. Restate the prompt, list what's in/out of scope, and get agreement. |
| **Working code beats UML** | Diagrams support the story; the compiler decides. The code should run and demonstrate the core flow. |
| **SOLID visible in structure** | Each class has one reason to change; variations (fee policy, split type, eviction algorithm) are pluggable, not `if/else` ladders. |
| **Extensibility is the real test** | The last 10 minutes are always *"now add X"* — a new vehicle type, a new limit algorithm, a new split mode. If that edit ripples through six classes, the design failed. |
| **Testability** | Inject the clock. Inject dependencies. Your demo doubles as the test suite. |

**Languages**: Python and Java dominate; every design below ships in **Python and C++** (as switchable tabs), with matching runnable files under `lld/` — the class structure is the point, not the syntax.

## The LLD Answer Skeleton

The five phases of a 45-minute LLD round, in order:

| Step | Time | Output |
|---|---|---|
| **Requirements** | ~5 min | Functional list, explicit non-goals, 3–5 edge cases named out loud |
| **Entities** | ~10 min | Nouns → classes; verbs → methods; relationships sketched (who owns whom) |
| **Class design** | ~5 min | Key data structures: enums for closed sets, dict/list choices, state owners |
| **Implementation** | ~15 min | Method signatures checked against requirements, then core flow coded |
| **Extensibility** | ~10 min | Demo the core flow, then handle the interviewer's "now add X" follow-ups |

Habits that pay for themselves in every problem:

- **Inject the clock** (`clock=time.time` default) — durations, expiries and fees become deterministic tests instead of `time.sleep(2)`.
- **Enums for closed sets** — `VehicleType`, `SplitType`, `OrderState`. Strings invite typos and hidden coupling.
- **Raise for illegal states** — duplicate plate, window full, split that doesn't sum. Don't return `-1` and hope.
- **Strategy for every "policy"** — fee calculation, split computation, rate-limit algorithm, elevator selection. Policies are what interviewers ask you to change.
- **Assume concurrency** — a lot lock, per-algorithm locks, and atomic check-and-consume make the "two gates / two requests at once" follow-up a non-event.
- **Bound the maps** — a client→limiter dict grows forever under a flood of unique IDs; an LRU cap or TTL keeps memory bounded.
- **Round exactly** — in money-splitting, rounding drift isn't cosmetics: it can break the settle loop. Give the remainder to the first participant so shares always sum to the amount.

---

## Worked Problems

Each problem is a self-contained page: requirements, class design with a diagram, runnable **Python + C++** implementations, and the interviewer follow-ups.

| Problem | Core classes | The one hard part |
|---|---|---|
| [Parking Lot](lld-parking-lot.md) | `Spot` / `Vehicle` / `Floor` / `Ticket` | O(1) free queues + lock |
| [Rate Limiter](lld-rate-limiter.md) | `TokenBucket` / `SlidingWindowLog` | atomic check-and-consume |
| [Splitwise (Simplified)](lld-splitwise.md) | `SplitStrategy` / `BalanceSheet` | net balances → settle that terminates |
| [Elevator System](lld-elevator-system.md) | `Elevator` + `Chooser` | direction-aware requests + SCAN + 3-tier dispatch |

---

## Rapid-Fire Sketches

For the problems you're less likely to get fully: know the **entities, the one hard part, and the patterns** — 5 minutes of whiteboard each.

### Vending Machine

- **Entities**: `VendingMachine` (context), `Item` (code, price, qty), `CoinNote` (denominations), inventory `dict[str, Item]`.
- **The hard part**: the **state machine** — Idle → MoneyInserted → Dispensing → Idle, with cancel-refund from MoneyInserted. A `State` pattern beats a boolean soup the moment "cancel" must behave differently per state.
- **Signatures**: `insert(money)`, `select(code)`, `dispense()`, `cancel()`, `refund()`.
- **Tricky edge cases**: insufficient money (accrue, don't reject), out-of-stock mid-selection (auto-refund), exact-change-only mode (no change to give), change-making (greedy works for canonical coin systems — say so).

### BookMyShow

- **Entities**: `Movie`, `Theatre` → `Screen` → `Show`, `Seat` (row, num, tier), `Booking` (state: Pending/Confirmed/Cancelled), `Payment`.
- **The hard part**: **seat contention**. The unit of contention is `(show_id, seat_id)`. Flow: **hold-then-confirm** — reserve selected seats for a TTL (say 5 min, timestamped), confirm on payment success, auto-release on expiry or payment failure.
- **Patterns**: pricing per seat tier is Strategy; booking lifecycle is State.
- **Tricky edge cases**: two users hold the same seat (the hold must be atomic — unique constraint on confirmed seats), partial payment failure releases only that booking's holds, show cancellation cascades refunds.

### Tic-Tac-Toe (N×N)

- **Entities**: `Board` (grid + `place(move)`), `Player` (symbol), `Game` (turn order, status), `Move`.
- **The hard part**: **O(1)-ish win checking** — keep a running count per player per row/column/diagonal/anti-diagonal; increment on `place` and compare to N. Never rescan the grid.
- **Tricky edge cases**: draw detection (moves exhausted, no winner), board reuse/reset, undo (Command pattern — wrap each move with its inverse), N>3 generalization comes free from the counting design.

### Snake & Ladder

- **Entities**: `Board` (size, `snakes: dict[from, to]`, `ladders: dict[from, to]`), `Dice` (injectable RNG), `Player` (position), `Game` (turn loop).
- **The hard part**: **the turn rule** — clarify with the interviewer: does an overshoot past the last cell bounce back, stay, or win? Default: exact roll required to finish (say it as an assumption). Resolve at most one jump per landing (no snake-onto-ladder chains unless asked).
- **Tricky edge cases**: dice is the injectable dependency (seeded RNG = reproducible tests), multiple players same cell (allowed unless asked), win check after jump resolution, not before.

---

## Interview Questions

1. **Which design patterns show up most in LLD rounds?**
   **Strategy** (fee policy, split mode, limit algorithm, pricing), **State** (elevator, vending machine, booking lifecycle), **Observer** (event/notification systems), **Factory** (creating typed objects from input), **Decorator** (layered behaviors like logging/caching around a core). Name the *where*, not just the *what* — see [OOP & Design Patterns](oop-design-patterns.md) for all sixteen.

2. **Why inject the clock instead of calling `time.time()` inside methods?**
   Three reasons: tests become deterministic (advance the fake clock instead of sleeping), time-based logic is exercised at boundaries (window edge, hour rollover), and simulated load/failure scenarios become trivial. It also cleanly answers "how would you test expiry?" in any problem with TTLs.

3. **How do you make `ParkingLot.park()` thread-safe without killing throughput?**
   Identify the shared mutable state first (free-spot structures, tickets map). Options, in increasing granularity: one global lock (correct, slow) → per-floor or per-SpotType locks (park operations rarely contend across types) → lock-free per-type free queues with CAS. Keep I/O (fee calc, logging) outside any critical section.

4. **Token bucket vs sliding window — when do you pick which?**
   Bucket: allows controlled bursts above the average rate, O(1) state — right for API gateways. Window log: exact enforcement of "N per window", O(N) memory per client — right for hard quotas and billing. If the interviewer says "strict contract", window wins; "be nice during spikes", bucket wins.

5. **How would you deploy the single-process rate limiter across 500 servers?**
   Central state in Redis with the check-and-consume as a Lua script (atomicity); keys per client with TTL. Alternative: sticky routing by client hash so each client hits one server — no shared state, but limits drift on rebalance. Discuss cold-start (empty Redis = everyone allowed until state builds) and fail-open vs fail-closed.

6. **In Splitwise, why settle on net balances instead of the debt graph?**
   Netting collapses mutual debts (A owes B 10, B owes A 10 → nothing) and decouples settlement from expense history. Settlement then only needs the net vector, and the minimum-transfer question becomes well-defined on that vector — where greedy is the standard (approximately optimal, ≤ n−1 transfers) answer.

7. **What do you do when a requirement arrives that your design can't absorb?**
   Say so immediately and show the minimal change. Worked example, [Parking Lot](lld-parking-lot.md): `FeePolicy.fee(vtype, seconds)` is **deliberately spot-agnostic** — it prices the *stay*, not the *place* — so "charge more for ground-floor spots" doesn't fit. Two honest options: widen the interface to take the `Ticket` (which already carries `spot_id`) so policies read what they need, or keep the narrow seam and add a `SpotPricing` decorator that scales the result by a spot multiplier. The answer that fails is silently hoping the interviewer doesn't notice the seam is too narrow; the answer that passes names the trade-off (widening forces every existing policy to ignore a new argument) and picks one. Interviewers test honesty under change pressure more than the original design. A one-interface-edit answer is a pass; a "I'd rewrite the lot" is a fail.

8. **Your code must survive the process dying mid-`park()`. What breaks?**
   The ticket exists but the spot may not be marked, or vice versa — the two writes aren't atomic. In-memory answer: order writes so recovery is possible (mark spot first, ticket second; on reload, reconcile spot→ticket). Real answer: this is why the source of truth moves to a DB with a transaction. Naming the *invariant that must hold* matters more than the mechanism.

## Cheat Sheet

```
LLD ROUND (45 min)
  Requirements    ~5   functional list + non-goals + edge cases OUT LOUD
  Entities        ~10  nouns -> classes, verbs -> methods, who OWNS whom
  Class design    ~5   enums for closed sets, dict/list choices, state owners
  Implementation  ~15  signatures BEFORE coding - recheck vs requirements
  Extensibility   ~10  demo core flow -> "now add X" follow-ups (they ARE the test)

NON-NEGOTIABLE HABITS
  inject clock (clock=time.time)     raise on illegal states
  Strategy for every "policy"        one class, one reason to change
  assume concurrency (lock it)       bound the maps (LRU/TTL cap)
  round exactly (money: remainder    -> first participant)

PROBLEM                  CORE CLASSES                  THE ONE HARD PART
  Parking Lot             Spot/Vehicle/Floor/Ticket      O(1) free queues + lock
  Rate Limiter            TokenBucket/SlidingWindowLog   atomic check-and-consume
  Splitwise               SplitStrategy/BalanceSheet     net balances -> settle that terminates
  Elevator                Elevator + Chooser            direction-aware requests + SCAN + 3-tier dispatch
  Vending Machine         State machine + inventory      cancel/refund per state
  BookMyShow              Show/Seat/Booking              hold-then-confirm (TTL)
  Tic-Tac-Toe             Board/Game                     O(1) win counters
  Snake & Ladder          Board/Dice/Player              turn + overshoot rule

FOLLOW-UP VOCABULARY
  "O(1) assignment"     -> free-spot queue per type (already done)
  "thread-safe"         -> lock every mutation, I/O outside critical section
  "unbounded memory"    -> LRU cap / TTL on per-client state
  "rounding drift"      -> remainder to first participant; guard the loop
  "across servers"      -> Redis + Lua atomic, or sticky routing
  "new variant"         -> new Strategy subclass, zero edits elsewhere
  "testable"            -> injectable clock + injected RNG + assert suite
```
