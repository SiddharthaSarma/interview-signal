# LLD Machine Coding Problems

## Table of Contents
1. [How the LLD Round Works](#how-the-lld-round-works)
2. [The LLD Answer Skeleton](#the-lld-answer-skeleton)
3. [Worked Problems](#worked-problems)
4. [Rapid-Fire Sketches](#rapid-fire-sketches)
5. [Interview Questions](#interview-questions)
6. [Cheat Sheet](#cheat-sheet)
7. [Where to Go Next](#where-to-go-next)

This is the field guide for the LLD (machine coding / object-oriented design) round: how the round is scored, the 45-minute script, four worked problems, four rapid-fire sketches, and the interview Q&A. Use it in two passes: first read How the LLD Round Works and The LLD Answer Skeleton, then read one worked problem end to end; closer to the round, rehearse the Rapid-Fire Sketches and the Cheat Sheet out loud.

> **Prerequisites.** This guide is the "apply it" layer. Theory lives in [OOP & Design Patterns](oop-design-patterns.md) and [SOLID Principles](solid-principles.md); class-diagram notation in [UML Diagrams](uml-diagrams.md).
>
> **Already covered elsewhere.** LRU cache (doubly linked list + hash map) is worked out in [Linked Lists](linked-lists.md) (Pattern 4), and eviction-policy trade-offs in [Caching](hld-caching.md) — so it is intentionally *not* duplicated here.

## How the LLD Round Works

The LLD (a.k.a. machine coding / object-oriented design) round gives you a small product prompt — *"design a parking lot"*, *"build a rate limiter"*, *"make Splitwise"* — and 45–90 minutes to produce **running, testable code** plus a narrated design. Where HLD asks *what components exist* ([HLD vs LLD](hld-fundamentals.md)), LLD asks *what classes, who owns what state, which method calls which*.

**What interviewers score.** The signals below matter more than the number of classes you name; the [LLD Answer Skeleton](#the-lld-answer-skeleton) turns them into a 45-minute script, and the [Cheat Sheet](#cheat-sheet) condenses the script for the last ten minutes before the round.

| Interviewer signal | What it means in practice |
|---|---|
| **Requirements first** | Candidates who start coding in minute one fail. Restate the prompt, list what's in and out of scope, and get agreement. |
| **Working code beats UML** | Diagrams support the story; the compiler decides. The code should run and demonstrate the core flow. |
| **SOLID visible in structure** | Each class has one reason to change; variations (fee policy, split type, rate-limit algorithm, elevator dispatch) are pluggable, not `if/else` ladders. |
| **Extensibility is the real test** | The last 10 minutes are always *"now add X"* — a new vehicle type, a new limit algorithm, a new split mode. If that edit ripples through six classes, the design failed. |
| **Testability** | Inject the clock. Inject dependencies. Your demo doubles as the test suite. |

**Languages.** Python and Java dominate; the four worked problems ship in **Python and C++** (switchable tabs), with matching runnable files under `lld/`. The class structure is the point, not the syntax.

## The LLD Answer Skeleton

The five phases of a 45-minute LLD round, in order. The timings are a guide, not a contract: the point is that requirements, entities, and data structures are settled before you type, and the last ten minutes are reserved for the follow-ups.

| Step | Time | Output |
|---|---|---|
| **Requirements** | ~5 min | Functional list, explicit non-goals, 3–5 edge cases named out loud |
| **Entities** | ~10 min | Nouns → classes; verbs → methods; relationships sketched (who owns whom) |
| **Class design** | ~5 min | Key data structures: enums for closed sets, dict/list choices, state owners |
| **Implementation** | ~15 min | Method signatures checked against requirements, then the core flow coded |
| **Extensibility** | ~10 min | Demo the core flow, then handle the interviewer's "now add X" follow-ups |

Habits that pay for themselves in every problem, each paired with the worked example that exercises it:

- **Inject the clock** (`clock=time.time` default) — [Parking Lot](lld-parking-lot.md) bills from `ticket.entry_ts`, and [Rate Limiter](lld-rate-limiter.md) tests refill and window boundaries. Durations, expiries, and fees become deterministic tests instead of `time.sleep(2)`.
- **Enums for closed sets** — `VehicleType` and `SpotType` in [Parking Lot](lld-parking-lot.md); `RequestType` and `Direction` in [Elevator System](lld-elevator-system.md). Strings invite typos and hidden coupling.
- **Raise for illegal states** — duplicate plate, full lot, unknown plate, a split that doesn't sum, an invalid rate-limiter config. Don't return `-1` or `None` and hope. ([Elevator System](lld-elevator-system.md) is the deliberate exception: its prompt asks for an out-of-bounds floor to return `false`.)
- **Strategy for every "policy"** — `FeePolicy` ([Parking Lot](lld-parking-lot.md)), `SplitStrategy` ([Splitwise](lld-splitwise.md)), `Algorithm` ([Rate Limiter](lld-rate-limiter.md)), `ElevatorChooser` ([Elevator System](lld-elevator-system.md)). Policies are what interviewers ask you to change.
- **Assume concurrency** — the lot-level lock in [Parking Lot](lld-parking-lot.md), per-algorithm locks in [Rate Limiter](lld-rate-limiter.md), and atomic check-and-consume make the "two gates / two requests at once" follow-up a non-event.
- **Bound the maps** — a client-to-limiter dict grows forever under a flood of unique IDs; the LRU cap in [Rate Limiter](lld-rate-limiter.md) keeps memory bounded and evicts from every structure.
- **Round exactly** — in money-splitting, rounding drift isn't cosmetic: it can break the settle loop. [Splitwise](lld-splitwise.md) gives the remainder to the first participant so shares always sum to the amount, with a residual guard as the last line of defense.

## Worked Problems

Each problem is a self-contained field guide: clarifying questions, requirements, core entities, class design with a diagram, focused implementation excerpts, a walkthrough, concurrency notes, extensibility follow-ups, level expectations, and the complete runnable Python + C++ source in an appendix.

| Problem | Core classes | The one hard part |
|---|---|---|
| [Parking Lot](lld-parking-lot.md) | `Spot` / `Vehicle` / `Floor` / `Ticket` | O(1) free queues + lock |
| [Rate Limiter](lld-rate-limiter.md) | `TokenBucket` / `SlidingWindowLog` | Atomic check-and-consume |
| [Splitwise (Simplified)](lld-splitwise.md) | `SplitStrategy` / `BalanceSheet` | Net balances → settle that terminates |
| [Elevator System](lld-elevator-system.md) | `Elevator` / `ElevatorChooser` / `Request` | Direction-aware requests + SCAN + 3-tier dispatch |

**What each problem teaches.** [Parking Lot](lld-parking-lot.md) is the cleanest place to see entity promotion (why `Floor` becomes a class here but stays an integer in the elevator problem), O(1) allocation via per-type queues, a fee Strategy with a deliberately narrow interface, and one coarse lock whose critical section is microseconds long. [Rate Limiter](lld-rate-limiter.md) shows two algorithms behind one interface, memory bounded as a requirement (LRU cap and eviction from every structure), and the design that makes the distributed 500-server follow-up a swap rather than a rewrite. [Splitwise](lld-splitwise.md) is the shortest problem but the sharpest on correctness: split validation, netting instead of a debt graph, and rounding handled so balances sum to zero and settlement always terminates. [Elevator System](lld-elevator-system.md) is the simulation problem: tick-based `step()`, direction-aware requests, SCAN movement, and a three-tier dispatch policy you can defend.

## Rapid-Fire Sketches

For the problems you are less likely to get fully: know the **entities, the one hard part, the patterns, and the edge cases** — five minutes of whiteboard each. Say the hard part and the edge cases out loud; they are what separates a sketch from a list of nouns.

### Vending Machine

- **Entities:** `VendingMachine` (context), `Item` (code, price, quantity), `CoinNote` enum (denominations), inventory `dict[str, Item]`; the context exposes `insert(money)`, `select(code)`, `dispense()`, `cancel()`, `refund()`.
- **Hard part:** the **state machine** — Idle → MoneyInserted → Dispensing → Idle, with cancel-refund from MoneyInserted. A `State` pattern beats boolean soup the moment "cancel" must behave differently per state.
- **Patterns:** State for the lifecycle; Strategy for change-making or pricing, so "exact change only" is a policy swap, not an `if` ladder.
- **Edge cases:** selecting before the balance covers the item (show the shortfall and keep accepting coins — don't dispense, don't eject the money); out-of-stock mid-selection (auto-refund); exact-change-only mode (refuse the sale before dispensing, not after); change-making (greedy works for canonical coin systems — say so, and note that limited coins in the machine call for bounded DP or a precomputed table).

### BookMyShow

- **Entities:** `Movie`, `Theatre` → `Screen` → `Show`, `Seat` (row, number, tier), `Booking` (state: Pending / Confirmed / Cancelled), `Payment`.
- **Hard part:** **seat contention**. The unit of contention is `(show_id, seat_id)`. Flow: **hold-then-confirm** — reserve selected seats for a TTL (say 5 minutes, timestamped), confirm on payment success, and auto-release on expiry or payment failure.
- **Patterns:** Strategy for per-seat-tier pricing; State for the booking lifecycle (Pending → Confirmed, or Pending → Cancelled on expiry or payment failure).
- **Edge cases:** two users try to hold the same seat (the hold must be a single atomic check-and-set; a unique constraint on `(show_id, seat_id)` is the backstop); partial payment failure releases only that booking's holds; show cancellation cascades refunds.

### Tic-Tac-Toe (N×N)

- **Entities:** `Board` (grid + `place(move)`), `Player` (symbol), `Game` (turn order, status), `Move`.
- **Hard part:** **O(1) win checking per move** — keep a running count per player per row, column, and the two diagonals; on `place`, increment the counters for that cell and if any reaches N, that player has won. Never rescan the grid.
- **Patterns:** Command for undo (each `Move` carries its inverse); a `WinChecker` Strategy only if the win condition can vary (for example, K-in-a-row on a larger board instead of a full N×N row), so the base game's counters stay one implementation rather than scattered through `place`.
- **Edge cases:** draw detection (all N×N cells filled with no winner — track the move count instead of inferring it); board reuse/reset (clear the counters with the grid); undo (only after a completed move, never before the first); the counting design generalizes to N > 3 for free, so skip any special-case 3×3 branch.

### Snake & Ladder

- **Entities:** `Board` (size, `snakes: dict[from, to]`, `ladders: dict[from, to]`), `Dice` (injectable RNG), `Player` (position), `Game` (turn loop).
- **Hard part:** **the turn rule** — clarify with the interviewer how an overshoot past the last cell behaves: bounce back, stay, or win? Default: an exact roll is required to finish, so an overshoot stays put (state that as an assumption). Resolve at most one jump per landing — no snake-onto-ladder or ladder-onto-snake chains unless asked.
- **Patterns:** dependency injection for the dice (a seeded RNG makes tests reproducible); a turn-order Strategy only if the rules vary (for example, rolling a six earns another turn); snakes and ladders as `from → to` lookup maps, so both are data rather than subclasses.
- **Edge cases:** an overshoot past the last cell (default: stay put — say the assumption out loud); a landing that would chain into a second jump (resolve only the first, unless asked); win check after jump resolution, not before (a ladder may deliver the win); multiple players on the same cell (allowed unless asked); an exact roll onto the final cell wins.

## Interview Questions

1. **Which design patterns show up most in LLD rounds?** **Strategy** (fee policy, split mode, rate-limit algorithm, elevator dispatch), **State** (elevator, vending machine, booking lifecycle), **Observer** (event and notification systems), **Factory** (creating typed objects from input), and **Decorator** (layered behaviors such as logging or caching around a core). Name the *where*, not just the *what*: Strategy appears in all four worked problems — `FeePolicy` in [Parking Lot](lld-parking-lot.md), `Algorithm` in [Rate Limiter](lld-rate-limiter.md), `SplitStrategy` in [Splitwise](lld-splitwise.md), and `ElevatorChooser` in [Elevator System](lld-elevator-system.md). For the full pattern catalog, see [OOP & Design Patterns](oop-design-patterns.md).
2. **Why inject the clock instead of calling `time.time()` inside methods?** Tests become deterministic (advance a fake clock instead of sleeping), time-based logic is exercised at its boundaries (a one-second stay, exactly one hour, one second over; a request exactly one window old), and simulated load or failure becomes trivial. It also cleanly answers "how would you test expiry?" for any TTL. Both [Parking Lot](lld-parking-lot.md) and [Rate Limiter](lld-rate-limiter.md) accept an injected `clock` — on the lot, and on each algorithm — which is what makes those boundary tests possible.
3. **How do you make `ParkingLot.park()` thread-safe without killing throughput?** Identify the shared mutable state first (the per-type free queues and the ticket map). Options, in increasing granularity: one global lock (correct, slow) → per-floor or per-`SpotType` locks (park operations rarely contend across types) → lock-free per-type free queues with CAS. Keep I/O (payment calls, logging) outside any critical section; fee arithmetic is cheap enough to stay in. The worked answer picks one lot-level lock because the critical section is hash lookups, a `deque.popleft`, a dict write, and the fee arithmetic — microseconds, with no I/O; see [Parking Lot](lld-parking-lot.md).
4. **Token bucket vs sliding window — when do you pick which?** Bucket: allows controlled bursts above the average rate, O(1) state — right for API gateways. Window log: exact enforcement of "N per window", O(max_requests) memory per client — right for hard quotas and billing. If the interviewer says "strict contract", window wins; "be nice during spikes", bucket wins. Both are walked through in [Rate Limiter](lld-rate-limiter.md).
5. **How would you deploy the single-process rate limiter across 500 servers?** Central state in Redis with the whole check-and-consume as a Lua script (atomicity), and per-client keys with TTL. Alternative: sticky routing by client hash so each client hits one server — no shared state, but limits drift on rebalance and a server dying resets its clients. Discuss cold start (an empty Redis means everyone is allowed until state builds) and fail-open vs. fail-closed (if Redis is down, do you admit or reject? Admitting is kinder to users; rejecting is kinder to the service — pick and justify). The interface is designed so an `Algorithm` over Redis is a swap; see [Rate Limiter](lld-rate-limiter.md) for the full path.
6. **In Splitwise, why settle on net balances instead of the debt graph?** Netting collapses mutual debts (A owes B 10 and B owes A 10 cancels to nothing) and decouples settlement from expense history. Settlement then only needs the net vector, and the minimum-transfer question becomes well-defined on that vector — where greedy is the standard answer (at most n−1 transfers, not guaranteed optimal). Worked through in [Splitwise](lld-splitwise.md).
7. **What do you do when a requirement arrives that your design can't absorb?** Say so immediately and show the minimal change. Worked example: in [Parking Lot](lld-parking-lot.md), `FeePolicy.fee(vtype, seconds)` is **deliberately spot-agnostic** — it prices the *stay*, not the *place* — so "charge more for ground-floor spots" doesn't fit. Two honest options: widen the interface to take the `Ticket` (which already carries `spot_id`) so policies can read what they need, or keep the narrow seam and add a `SpotPricing` decorator that scales the result by a spot multiplier. The failing answer is silently hoping the interviewer doesn't notice the seam is too narrow; the passing answer names the trade-off (widening forces every existing policy to accept and ignore the extra input) and picks one. Interviewers test honesty under change pressure more than the original design: a one-interface-edit answer passes; a "rewrite the whole lot" answer fails.
8. **Your code must survive the process dying mid-`park()`. What breaks?** The ticket and the spot occupancy are two writes that aren't atomic: the ticket may exist without the spot marked, or the spot may be marked with no ticket. In-memory answer: order the writes so recovery is possible (mark the spot first, record the ticket second; on reload, reconcile spot → ticket and release any spot with no ticket). Real answer: move the source of truth to a database with a transaction. Naming the invariant that must hold — every occupied spot has exactly one open ticket — matters more than the mechanism. See the crash ordering in [Parking Lot](lld-parking-lot.md).

## Cheat Sheet

The one-page rehearsal sheet. Problem-by-problem recall lives in [Worked Problems](#worked-problems) and [Rapid-Fire Sketches](#rapid-fire-sketches); this is what to run in the ten minutes before the round.

**The 45-minute script**

| Min | Phase | What you say or produce |
|---|---|---|
| ~5 | **Requirements** | Functional list, explicit non-goals, 3–5 edge cases out loud |
| ~10 | **Entities** | Nouns → classes, verbs → methods, who owns whom |
| ~5 | **Class design** | Enums for closed sets, dict/list choices, state owners |
| ~15 | **Implementation** | Signatures before coding, rechecked against the requirements |
| ~10 | **Extensibility** | Demo the core flow, then handle the "now add X" follow-ups — they are the test |

**Non-negotiable habits**

- **Inject the clock** (`clock=time.time` default) — deterministic tests, no `sleep`.
- **Enums for closed sets** — strings invite typos and hidden coupling.
- **Raise on illegal states** — don't return sentinels.
- **Strategy for every "policy"** — one class, one reason to change.
- **Assume concurrency** — lock the shared state, keep I/O outside the critical section.
- **Bound the maps** — LRU cap or TTL on per-client state.
- **Round exactly** — remainder to the first participant; guard the settle loop.

**Follow-up vocabulary**

| Interviewer says | You reach for |
|---|---|
| "Make assignment O(1)." | One free-spot FIFO queue per `SpotType`; `park` pops, `unpark` pushes — already done. |
| "Make it thread-safe." | Lock every mutation, keep I/O outside the critical section, and name the lock's granularity. |
| "This grows without bound." | LRU cap or TTL on per-client state; evict from every structure. |
| "Rounding drift?" | Remainder to the first participant; a residual guard in `settle()`. |
| "Across 500 servers?" | Redis + Lua for atomic check-and-consume, or sticky routing; discuss cold start and fail-open vs. fail-closed. |
| "Add a new variant." | New Strategy subclass (`FeePolicy`, `SplitStrategy`, `Algorithm`, `ElevatorChooser`); zero edits elsewhere. |
| "How do you test that?" | Inject the clock (and the RNG); assert boundary values instead of sleeping. |
| "The process dies mid-`park()`?" | Order the writes (spot, then ticket), reconcile on reload; a DB transaction in production. |
| "Pricing depends on the spot?" | `FeePolicy.fee(vtype, seconds)` is spot-agnostic on purpose; widen it to `Ticket` or add a `SpotPricing` decorator. |

**What separates junior, mid, and senior**

| Level | What the bar looks like |
|---|---|
| **Junior** | A working demo of the core flow: entities modeled, the happy path runs, obvious invalid input is handled. A scan for a free spot, a single rate-limit algorithm, or a simple fee is fine. |
| **Mid** | Chooses and defends the mechanism: O(1) allocation where it matters, Strategy seams for every policy, exact boundary rules, an injected clock and deterministic tests, illegal states that raise, and a lock around the shared state when the system is concurrent. |
| **Senior** | Anticipates the follow-up: asks simulation-vs-transactional up front, separates fit from selection, names the narrow seam and the cost of widening it, defends lock granularity, states the crash invariant and the FIFO trade-off, treats bounded memory as a requirement, and makes the distributed swap a class swap. |

## Where to Go Next

Go deeper on the theory in [OOP & Design Patterns](oop-design-patterns.md), [SOLID Principles](solid-principles.md), and [UML Diagrams](uml-diagrams.md), then work the four problems end to end: [Parking Lot](lld-parking-lot.md), [Rate Limiter](lld-rate-limiter.md), [Splitwise (Simplified)](lld-splitwise.md), and [Elevator System](lld-elevator-system.md). For the system-level counterpart, continue to [HLD Fundamentals](hld-fundamentals.md). If you have only ten minutes before the round, read the [Rapid-Fire Sketches](#rapid-fire-sketches) and the [Cheat Sheet](#cheat-sheet) out loud.
