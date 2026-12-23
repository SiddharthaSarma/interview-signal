# LLD Problem: Parking Lot

> **Part of [LLD Machine Coding Problems](lld-problems.md)** — the other worked problems, the answer skeleton, and interview Q&A live there.

**Prompt**: *"Design a multi-floor parking lot. Vehicles of different types park; you issue a ticket on entry, compute the fee on exit, and can report how many spots are free."*

## Clarifying Questions

Before touching classes, pin down the spec. This back-and-forth takes 1–3 minutes and is the difference between designing the right system and the one you invented. The four areas to cover: **core actions, error handling, boundaries, future extensions.**

> **You:** "How many floors, and how are spots distributed across them — same layout on every floor?"
>
> **Interviewer:** "Two floors, configurable spot counts per floor and per type. Don't hardcode a layout."
>
> *Takeaway: Configuration is constructor input, not constants. That kills any design where `ParkingLot` knows it has "floor 0" and "floor 1".*

> **You:** "Which vehicle types, and which spots can each one use?"
>
> **Interviewer:** "Motorcycle, Car, Truck. Motorcycles take motorcycle spots, cars take compact or large, trucks take large only."
>
> *Takeaway: A closed, many-to-one mapping. Model it first — it decides both allocation and the "is there room?" answer, and it is the rule most likely to change ("now add EV spots").*

> **You:** "What's on the ticket, and how is the fee computed — flat hourly, per vehicle type, and how do partial hours round?"
>
> **Interviewer:** "Ticket records the entry time. Hourly rate per vehicle type, partial hours round up."
>
> *Takeaway: Fee policy is a Strategy: it is the single most likely thing to change mid-round ("now the first hour is a flat 4 USD"). Rounding up is a business rule, so say it out loud.*

> **You:** "Is this a **simulation** with a `step()` tick loop, or a **transactional system** where entry and exit are instant operations?"
>
> **Interviewer:** "Transactional. Cars arrive and leave; nothing moves on a clock."
>
> *Takeaway: This is the senior-level question, and the mirror of the elevator problem. There, you asked whether to model `step()`; here the answer is the opposite — there is no tick loop, so there is no `step()` and no vehicle state machine. What replaces it is concurrency: arrivals and departures interleave, and time only enters through the ticket timestamp. Ask this explicitly.*

> **You:** "Multiple entry and exit gates operating at once?"
>
> **Interviewer:** "Assume yes — don't let two gates hand out the same spot."
>
> *Takeaway: Shared mutable state (free-spot queues + ticket map) needs one owner and one lock. Make it safe even though the final requirements list it as out of scope.*

> **You:** "What happens when the lot is full for a vehicle type, or someone unparks a plate that never entered?"
>
> **Interviewer:** "Raise a clear error. Don't return null and hope the caller checks."
>
> *Takeaway: Illegal states raise. Returning `-1` or `None` is how double-bookings get shipped.*

> **You:** "Payment processing, reservations, or valet?"
>
> **Interviewer:** "No. Just park, unpark, and free-spot counts."
>
> *Takeaway: Out of scope, and say so out loud rather than half-building a payment flow.*

## Final Requirements

| In scope | Out of scope (say so out loud) |
|---|---|
| Multiple floors; spot types: Motorcycle / Compact / Large | Payment processing, reservations, valet |
| Vehicle fits: Motorcycle→Motorcycle, Car→Compact+Large, Truck→Large only | Hardware (gates, cameras, display boards) |
| Ticket on entry, fee on exit (hourly, per type, partial hours round up) | Tick-based simulation / vehicle movement |
| Free-spot count **per vehicle type** (not per spot type) | Multiple entrances/exits — *but the design makes it safe anyway* |
| Illegal states raise: full lot, duplicate plate, unknown plate | Dynamic reconfiguration of the lot after construction |

**Edge cases to name up front**: lot full for one type while another has room; duplicate plate parks twice; unpark with no ticket; a spot freed and immediately re-parked (FIFO order); exactly-one-hour vs one-second-over billing; a sub-minute stay (minimum one hour); two gates racing for the last spot.

## Core Entities and Relationships

Scan the requirements for nouns with behavior or state:

- **Vehicle** — the thing arriving. Carries a type and an identity (plate). **Clear entity.**
- **Spot** — a physical place with a type and an optional occupant. **Clear entity.**
- **Floor** — in the [Elevator System](lld-elevator-system.md) problem, `Floor` stayed an integer because a floor had no state; here it *owns* spots, so **it becomes a class.** The contrast is the point: promote a noun to a class when it owns state, not because it sounds important.
- **Ticket** — the receipt handed to the driver. **Clear entity**, and it is the one that makes `unpark` possible.
- **ParkingLot** — owns the floors, the allocation structures, and the open tickets. **Clear entity.**

| Entity | Responsibility |
|---|---|
| **ParkingLot** | The orchestrator. Owns free-spot queues and open tickets; `park` allocates, `unpark` releases and charges. Doesn't know the fee formula. |
| **Floor** | Owns a floor's `Spot` objects and gives them IDs. Doesn't allocate anything — allocation is lot-wide. |
| **Spot** | A typed slot and its current occupant (or none). No rules about who *may* park there. |
| **Vehicle** | Type + plate. The fit rules hang off `VehicleType`, not off the vehicle instance. |
| **Ticket** | Receipt: plate, vehicle type, spot id, entry timestamp. Created on entry, popped on exit. |
| **FeePolicy** | Strategy: hours stayed → money. |

**Why is `Ticket` a class when the spot could just hold the entry time?** Because the driver holds the receipt, not the spot, and `unpark(plate)` needs the stay's details. The lot keys open tickets by plate, so one lookup recovers `entry_ts`, `vtype`, and `spot_id`; the spot only records who is parked in it. Putting the entry time on `Spot` would tie billing data to physical occupancy and leave `unpark` with no plate lookup. The ticket map is the lot's open-ticket ledger; the spot is just real estate. A closed-ticket log for audits or a lost-ticket flow is the natural extension on the ticket side.

## Class Design

Nouns: *lot, floor, spot, vehicle, ticket, fee policy*. Verbs: *park, unpark, fits, fee*. Three decisions to narrate:

1. **Allocation is O(1), not a scan.** One FIFO queue of free spots per `SpotType`; `park` pops, `unpark` pushes. Worth naming the trade-off out loud: allocation is FIFO *lot-wide*, and a freed spot goes to the tail, so with other free spots in the queue a re-parking car gets a different spot than the one it just vacated. If the interviewer wants "first free on the lowest floor," keep a queue per `(floor, type)` instead — same idea, finer key.
2. **The fit rule and the fee rule are both policies, but of different kinds.** `VehicleType.fits` is a *closed mapping* — three cases, no variation, so it belongs on the enum. `FeePolicy` is a *Strategy object*: fees are what the interviewer will change, and the Strategy pattern is covered in [OOP & Design Patterns](oop-design-patterns.md). (In C++, the enum method becomes a free function `fits(vtype, spot_type)`; enums can't carry methods.)
3. **One lot-level lock serializes the whole park/unpark transaction.** Concurrent gates can never double-book, and the critical section contains no I/O, so it is short.

### Bad Solution: Scan Every Spot for the First Free Fit

```python
def park(self, vehicle):
    for floor in self.floors:                 # O(floors)
        for spot in floor.spots:              # O(spots per floor)
            if spot.vehicle is None and vehicle.vtype.fits(spot.spot_type):
                spot.vehicle = vehicle
                ...
```

It is correct, and it is what most candidates write. The cost is O(total spots) per arrival, which is the bottleneck in the one operation the system does all day. It also silently encodes a policy — "lowest floor, first spot" — inside a nested loop, so changing it means rewriting the scan.

### Great Solution: One Free-Spot Queue Per SpotType

Build the queues once in the constructor; `park` pops from the first candidate type that has a free spot, `unpark` pushes back. Both O(1).

```python
for spot_type in vehicle.vtype.candidate_types():   # O(1) - at most 2 types
    queue = self.free_queues[spot_type]
    if queue:
        spot = queue.popleft()                      # O(1) - no floor scan
```

**Why `candidate_types()` and not `fits()` in the hot path?** `fits(spot_type)` answers a yes/no question about one spot, so using it for allocation means iterating candidates to ask it — the scan comes back. `candidate_types()` returns the *preferred order* of queues to try (`[COMPACT, LARGE]` for a car), so allocation is a queue lookup. `fits` stays on the enum as the declarative rule (useful for validating a requested spot or explaining the mapping), while `candidate_types` is the allocation index derived from it.

### Bad Solution: Fee Calculation Inline in `ParkingLot`

```python
def unpark(self, plate):
    ...
    hours = max(1, math.ceil(seconds / 3600))
    if ticket.vtype is VehicleType.MOTORCYCLE:    # every new rate scheme
        return hours * 2.0                        # edits the class that
    elif ticket.vtype is VehicleType.CAR:         # already owns allocation,
        return hours * 5.0                        # tickets, and locking
    return hours * 8.0
```

Now "make the first hour 4 USD flat" touches the same class as "fix a concurrency bug." Two reasons to change in one class — the definition of what SRP warns against (see [SOLID Principles](solid-principles.md)).

### Great Solution: `FeePolicy` Strategy

`ParkingLot` calls `self.fee_policy.fee(ticket.vtype, elapsed)`. New pricing = new subclass, zero edits anywhere else. Note what the interface takes: `(vtype, seconds)`. It is **deliberately spot-agnostic** — the policy prices the *stay*, not the *place*. That is the seam to name when the interviewer asks for location-based pricing (see Extensibility).

The resulting object graph:

```mermaid
classDiagram
    class VehicleType {
        <<enumeration>>
        MOTORCYCLE
        CAR
        TRUCK
        +fits(spot_type) bool
        +candidate_types() List
    }
    class SpotType {
        <<enumeration>>
        MOTORCYCLE
        COMPACT
        LARGE
    }
    class Vehicle {
        +vtype: VehicleType
        +plate: str
    }
    class Spot {
        +spot_id: str
        +spot_type: SpotType
        +vehicle: Vehicle or None
    }
    class Floor {
        +floor_no: int
        +spots: List~Spot~
    }
    class Ticket {
        +plate: str
        +vtype: VehicleType
        +spot_id: str
        +entry_ts: float
    }
    class FeePolicy {
        +fee(vtype, seconds) float
    }
    class ParkingLot {
        +floors: List~Floor~
        +tickets: Dict
        +spot_index: Dict
        +free_queues: Dict~SpotType, Queue~
        +park(vehicle) Ticket
        +unpark(plate) float
        +available_spots(vtype) int
        +occupant(spot_id) Vehicle or None
    }
    ParkingLot "1" o-- "1..*" Floor : owns
    Floor "1" o-- "1..*" Spot : owns
    Spot "1" --> "0..1" Vehicle : holds
    Vehicle --> VehicleType
    Spot --> SpotType
    Ticket --> VehicleType
    ParkingLot "1" o-- "1" FeePolicy : delegates fees
    ParkingLot ..> Ticket : creates
```

## Implementation

Four mechanisms carry the design: the fit mapping on `VehicleType`, the O(1) free-queue allocation in `park`, the `FeePolicy` Strategy, and the locked check-and-release in `unpark`. `available_spots` is deliberately just a sum over the candidate queues, so it shares the same fit mapping. The complete runnable files live at `lld/parking_lot.py` and `lld/parking_lot.cpp`; the full listings, including the self-test that exercises the fit rules, the fee boundaries, the Strategy swap, and a concurrency race, are in [Appendix: Full Runnable Source](#appendix-full-runnable-source). The excerpts below match the source and keep only the comments that teach.

### Fit rules are a closed mapping

`VehicleType` owns two related answers. `fits(spot_type)` is the declarative rule — a motorcycle needs a motorcycle spot, a car takes compact or large, a truck takes large only. `candidate_types()` is the allocation index: the same rule expressed as the preferred order of free queues to try (`COMPACT` then `LARGE` for a car). The C++ twin keeps the same pairing with free functions `fits` and `CandidateTypes`, because C++ enums cannot carry methods.

**Python**

```python
class VehicleType(Enum):
    MOTORCYCLE = 1
    CAR = 2
    TRUCK = 3

    def fits(self, spot_type: SpotType) -> bool:
        if self is VehicleType.MOTORCYCLE:
            return spot_type is SpotType.MOTORCYCLE
        if self is VehicleType.CAR:
            return spot_type in (SpotType.COMPACT, SpotType.LARGE)
        return spot_type is SpotType.LARGE   # truck

    # Which SpotTypes a vehicle can use, most-preferred first (for O(1) lookup).
    def candidate_types(self) -> list[SpotType]:
        if self is VehicleType.MOTORCYCLE:
            return [SpotType.MOTORCYCLE]
        if self is VehicleType.CAR:
            return [SpotType.COMPACT, SpotType.LARGE]
        return [SpotType.LARGE]
```

**C++**

```cpp
enum class SpotType { Motorcycle, Compact, Large };
enum class VehicleType { Motorcycle, Car, Truck };

bool fits(VehicleType v, SpotType s) {
    switch (v) {
        case VehicleType::Motorcycle: return s == SpotType::Motorcycle;
        case VehicleType::Car:        return s == SpotType::Compact || s == SpotType::Large;
        case VehicleType::Truck:      return s == SpotType::Large;
    }
    return false;
}

// Which SpotTypes a vehicle can use, most-preferred first (for O(1) lookup).
std::vector<SpotType> CandidateTypes(VehicleType v) {
    switch (v) {
        case VehicleType::Motorcycle: return {SpotType::Motorcycle};
        case VehicleType::Car:        return {SpotType::Compact, SpotType::Large};
        case VehicleType::Truck:      return {SpotType::Large};
    }
    return {};
}
```

### Allocation in O(1)

The constructor builds one FIFO queue per `SpotType` (`free_queues`) and a `spot_index` for spot-id lookups. `park` then takes one lot-level lock, rejects a duplicate plate before touching a queue, and walks at most two candidate types. The first non-empty queue yields the spot with `popleft` (Python) or `pop_front` (C++), and the ticket records the entry timestamp from the injected clock. In C++, spots are built once inside `Floor` and never moved, so the queues and index can hold `Spot*`.

Two details are load-bearing. The duplicate check happens *before* the pop, so a rejected park never leaks a spot out of the queue. And the free queue is lot-wide FIFO, so `unpark` pushes to the tail and a returning car gets the next queued spot, not necessarily the one it left.

**Python**

```python
class ParkingLot:
    def __init__(self, floors: list[Floor], fee_policy: FeePolicy | None = None,
                 clock: Callable[[], float] = time.time) -> None:
        self.floors = floors
        self.fee_policy = fee_policy or FeePolicy()
        self.clock = clock
        self.tickets: dict[str, Ticket] = {}       # plate -> ticket
        self.spot_index: dict[str, Spot] = {s.spot_id: s for f in floors for s in f.spots}
        # O(1) allocation: one FIFO queue of free spots per SpotType.
        self.free_queues: dict[SpotType, deque[Spot]] = defaultdict(deque)
        for f in floors:
            for spot in f.spots:
                self.free_queues[spot.spot_type].append(spot)
        self._lock = threading.Lock()

    def park(self, vehicle: Vehicle) -> Ticket:
        with self._lock:                             # serialize the whole transaction
            if vehicle.plate in self.tickets:
                raise ValueError(f"vehicle {vehicle.plate} is already parked")
            for spot_type in vehicle.vtype.candidate_types():
                queue = self.free_queues[spot_type]
                if queue:
                    spot = queue.popleft()           # O(1) - no floor scan
                    spot.vehicle = vehicle
                    ticket = Ticket(vehicle.plate, vehicle.vtype,
                                    spot.spot_id, self.clock())
                    self.tickets[vehicle.plate] = ticket
                    return ticket
            raise ValueError("parking lot is full")
```

**C++**

```cpp
class ParkingLot {
public:
    ParkingLot(std::vector<Floor> floors,
               std::shared_ptr<FeePolicy> fee_policy = nullptr,
               std::function<double()> clock = NowSeconds)
        : floors_(std::move(floors)),
          fee_policy_(fee_policy ? std::move(fee_policy) : std::make_shared<FeePolicy>()),
          clock_(std::move(clock)) {
        for (auto& floor : floors_)
            for (auto& spot : floor.spots) {
                spot_index_[spot.spot_id] = &spot;      // stable: spots never reallocate
                free_queues_[spot.spot_type].push_back(&spot);   // O(1) allocation
            }
    }

    Ticket park(const Vehicle& vehicle) {
        std::lock_guard<std::mutex> lock(mutex_);   // serialize the whole transaction
        if (tickets_.count(vehicle.plate))
            throw std::invalid_argument("vehicle " + vehicle.plate + " is already parked");
        for (SpotType st : CandidateTypes(vehicle.vtype)) {
            auto& queue = free_queues_[st];
            if (!queue.empty()) {
                Spot* spot = queue.front();
                queue.pop_front();                  // O(1) - no floor scan
                spot->vehicle = vehicle;
                Ticket ticket{vehicle.plate, vehicle.vtype, spot->spot_id, clock_()};
                tickets_[vehicle.plate] = ticket;
                return ticket;
            }
        }
        throw std::invalid_argument("parking lot is full");
    }
```

### Fees behind a Strategy

`ParkingLot` holds a `FeePolicy` and calls it from `unpark` as `self.fee_policy.fee(ticket.vtype, elapsed)` (C++: `fee_policy_->fee(...)`). The default policy bills a per-type hourly rate and rounds partial hours up with a one-hour minimum: `max(1, ceil(seconds / 3600))`. The constructor accepts a replacement policy, so the swap needs no edits to `ParkingLot`.

Notice what the interface does not take: a spot or a floor. The policy prices the stay, not the place. That narrowness is deliberate — it keeps every policy simple, and it is the seam to name when the interviewer asks for location-based pricing.

**Python**

```python
class FeePolicy:
    """Strategy: hourly fee per vehicle type; partial hours round up."""

    RATES = {VehicleType.MOTORCYCLE: 2.0, VehicleType.CAR: 5.0, VehicleType.TRUCK: 8.0}

    def fee(self, vtype: VehicleType, seconds: float) -> float:
        hours = max(1, math.ceil(seconds / 3600))
        return hours * self.RATES[vtype]
```

**C++**

```cpp
class FeePolicy {
public:
    virtual ~FeePolicy() = default;
    virtual double fee(VehicleType vtype, double seconds) const {
        static const std::unordered_map<VehicleType, double> rates = {
            {VehicleType::Motorcycle, 2.0}, {VehicleType::Car, 5.0}, {VehicleType::Truck, 8.0}};
        int hours = std::max(1, static_cast<int>(std::ceil(seconds / 3600.0)));
        return hours * rates.at(vtype);
    }
};
```

### Atomic release and billing

`unpark` is one critical section: pop the ticket by plate (raise if missing), look up the spot, clear the occupant, push the spot back to its type's queue, and compute the fee from the ticket's entry timestamp and the current clock. Keeping the release and the billing under the same lock means a spot cannot be re-issued while its old ticket is still being settled.

The ordering is deliberate: the ticket is removed first, then the spot is cleared and returned. The lock hides the intermediate state from other callers; if the process dies mid-`unpark`, the failure mode is a spot that never reaches the free queue (still occupied or already cleared), so the lot loses capacity — not a live ticket pointing at a re-issued spot. That trade-off is worth naming out loud in the crash follow-up.

**Python**

```python
    def unpark(self, plate: str) -> float:
        with self._lock:
            ticket = self.tickets.pop(plate, None)
            if ticket is None:
                raise ValueError(f"no ticket for {plate}")
            spot = self.spot_index[ticket.spot_id]
            spot.vehicle = None
            self.free_queues[spot.spot_type].append(spot)   # give the spot back
            return self.fee_policy.fee(ticket.vtype, self.clock() - ticket.entry_ts)
```

**C++**

```cpp
    double unpark(const std::string& plate) {
        std::lock_guard<std::mutex> lock(mutex_);
        auto it = tickets_.find(plate);
        if (it == tickets_.end())
            throw std::invalid_argument("no ticket for " + plate);
        Ticket ticket = it->second;
        tickets_.erase(it);
        Spot* spot = spot_index_.at(ticket.spot_id);
        spot->vehicle.reset();
        free_queues_[spot->spot_type].push_back(spot);   // give the spot back
        return fee_policy_->fee(ticket.vtype, clock_() - ticket.entry_ts);
    }
```

## Walkthrough

Walk through a concrete scenario out loud; it catches logic bugs before the interviewer does.

**Lot: floor 0 has M1, C1, C2, L1; floor 1 has M1, C1. Clock starts at t = 1000.**

| Action | Free queues after | Ticket / result |
|---|---|---|
| `park(Car "KA-01")` | COMPACT: [0-C2, 1-C1] | `Ticket(KA-01, CAR, 0-C1, 1000)` |
| `park(Motorcycle "KA-02")` | MOTORCYCLE: [1-M1] | `Ticket(KA-02, MOTORCYCLE, 0-M1, 1000)` |
| `park(Truck "KA-03")` | LARGE: [] | `Ticket(KA-03, TRUCK, 0-L1, 1000)` — LARGE is the truck's only candidate |
| `available_spots(CAR)` | — | **2** (0-C2 + 1-C1), not 3 — the empty motorcycle spot 1-M1 is not a car spot |
| `available_spots(TRUCK)` | — | **0** — the single LARGE spot is taken, even though 3 spots are empty |
| t += 5400; `unpark("KA-01")` | COMPACT: [0-C2, 1-C1, 0-C1] | fee = `ceil(1.5)` = 2h × 5 USD = **10 USD** |
| `park(Car "KA-01")` | COMPACT: [1-C1, 0-C1] | **0-C2** — 0-C1 went to the queue *tail*, so it is not immediately reused |

Both the Python and C++ self-tests replay this scenario before moving on to the fee boundaries, the Strategy swap, and the concurrency race.

Two things this trace makes visible, and both are the kind of thing interviewers probe:

- **`available_spots` is per vehicle type, not per spot type.** After the truck parks, three spots are empty, but the answer for trucks is 0 and for cars is 2. A candidate who returns "number of empty spots" has the wrong signature semantics, not just a wrong number.
- **A freed spot goes to the queue tail.** Re-parking KA-01 lands on 0-C2, not the 0-C1 it just left. That is the FIFO trade-off stated earlier — it spreads wear across spots but loses "same spot back," and it is why "first free on the lowest floor" needs a per-(floor, type) queue.

## Correctness and Concurrency

Two passes keep the design honest: a checklist to run while implementing, and the concurrency argument for the lock.

### Edge-case checklist

Present this out loud while implementing:

1. **Duplicate plate** → raise *before* touching any queue. If you check after popping a spot, a rejected park has silently leaked a spot out of the free queue.
2. **Empty lot** → the candidate-type loop finds no non-empty queue → raise "full". Never index `queue[0]` on an empty deque.
3. **Free the spot on release** → `unpark` must push the spot back *and* clear `spot.vehicle`, or the spot is free-but-occupied.
4. **Bill from the ticket, not the spot** → compute `clock() - entry_ts` from the ticket you popped; the spot has already been cleared by the time the fee is computed, and it never owned the billing data.
5. **Order of the ticket removal and spot release in `unpark`** → erase the ticket first, then release the spot. If the process dies between them, the spot may stay occupied or never reach the free queue, so the lot loses capacity; the reverse order leaves a live ticket pointing at a spot someone else now owns.

### Concurrency

The shared mutable state is the per-type free queues, the ticket map, and each `Spot`'s occupant field; `spot_index` is a read-only lookup from spot id to `Spot`. A `park` pops a spot from a queue, writes its occupant, and records a ticket; `unpark` touches the same three in reverse, so they must move together. The lock therefore covers the whole transaction: `with self._lock:` in Python and `std::lock_guard<std::mutex> lock(mutex_);` in C++. `available_spots` and `occupant` take the same lock, so a reader never sees a half-updated pair. In C++, the lock is `mutable` so the `const` readers can take it.

The critical section is a dict lookup, a `popleft` or `push_back`, and a dict write — microseconds, and no I/O. That is why a coarse lock is the *right* answer here rather than a lazy one: the contention window is far smaller than a gate transaction, so per-type locks buy little and cost you a cross-structure race. Name the upgrade path anyway: if the lot grew to thousands of spots with heavy contention, split to per-`SpotType` locks; if allocation became cross-structure, use a lock-free queue with CAS.

The self-test makes the argument concrete. Its final block runs 8 gates against 4 compact spots on a fresh lot, then asserts exactly 4 winners, 4 distinct spot ids, every winning spot occupied, and `available_spots(CAR) == 0`; a further `park` must raise. That is the double-booking and over-admit check in one pass. The test also pins the single-threaded contract: ticket fields, per-type counts, the illegal-state raises, the 1-second / 1-hour / 1-second-over fee boundaries, the 1.5-hour round-up, the FIFO tail, and the `FlatFirstHour` swap.

## Extensibility

For each follow-up, name the class that changes, the class that does not, and the trade-off.

1. **"First hour is 4 USD flat, then the standard hourly rate."** New `FeePolicy` subclass — the exact case the self-test exercises as `FlatFirstHour`. `ParkingLot` doesn't change. In Python the subclass reuses the inherited `RATES`; in C++ the self-test restates the rate map because the base's is function-local — lift the rates to a shared member when you write this for real, so the two policies cannot drift.
2. **"Charge more for spots near the exit / on the ground floor."** This is the follow-up that probes the seam. `FeePolicy.fee(vtype, seconds)` is *deliberately spot-agnostic* — it prices the stay, not the place. Adding location pricing means widening the interface to `fee(ticket)` or `fee(vtype, seconds, spot)`; the cost is that every existing policy has to accept and ignore a new argument. The cleanest upgrade is to pass the whole `Ticket` (which already carries `spot_id`) and let policies read what they need, or to keep `fee(vtype, seconds)` and give the *lot* a `SpotPricing` decorator that scales the result by a spot's multiplier. Say which you would pick and why — the interesting part is that you noticed the seam is narrow on purpose.
3. **"Add electric-vehicle charging spots."** New `SpotType.EV_CHARGING`, plus one line in `fits` and one in `candidate_types`. That is the payoff of keeping the fit rule as a single closed mapping: the change is in one place, and the constructor builds queues from each spot's `spot_type`, so the allocation plumbing needs no edit at all.
4. **"Handicapped priority spots."** This is a *selection* policy, not a *fit* rule — a handicapped permit holder can legally park anywhere, you just prefer certain spots for them. So it does **not** go into `fits`. Add a flag on `Spot` and a `SpotSelector` Strategy that the lot consults when choosing among a type's free queue, or give priority permits their own candidate ordering. The distinction worth stating: **fit = what's allowed, selection = what's preferred**, and conflating them is what makes `fits` grow into an unmaintainable ladder.
5. **"Multiple entry gates with their own queues."** The lot-level lock already makes concurrent gates safe. If you want per-gate fairness so one gate cannot starve another, put a bounded queue in front of `park` per gate and drain round-robin — the lot's internals don't change.
6. **"What if the process dies mid-`park()`?"** The ticket and the spot occupancy are two writes that aren't atomic. In-memory answer: order the writes so recovery is possible (occupy the spot, then record the ticket; on reload, reconcile spot→ticket and release any occupied spot with no open ticket). Real answer: this is why the source of truth moves to a database with a transaction. Naming the *invariant that must hold* — every occupied spot has exactly one open ticket — matters more than the mechanism.

## What's Expected at Each Level

- **Junior** — model the entities (`Vehicle`, `Spot`, `Floor`, `Ticket`), implement a working `park`/`unpark` that finds a free spot of a matching type, handle the full-lot case, and charge a simple hourly fee. Scanning all spots for a free one is acceptable; a demo that parks a car, a bike, and a truck and prints the fee is the bar.
- **Mid-level** — O(1) allocation via per-type free queues (and the ability to say *why* scanning is the bottleneck); `FeePolicy` as a Strategy rather than inline `if/elif`; illegal states raise rather than return `None`; free-count is per vehicle type, not per spot type; the injected clock makes fee tests deterministic instead of `sleep`-based. Concurrency handled with a lot-level lock.
- **Senior** — ask the simulation-vs-transactional clarifying question up front and let it shape the design (no `step()`, concurrency instead); separate the *fit* rule from the *selection* policy and say which follow-ups land in which; name the FIFO/lot-wide allocation trade-off and its fix (per-(floor, type) queues) before being asked; explain why one coarse lock is correct given a microsecond critical section, and sketch the upgrade path; note the crash-mid-`park` invariant and the DB answer; keep `FeePolicy` spot-agnostic *on purpose* and explain the cost of widening it.

## Follow-up Questions and Pushback

Expect at least two of these. Answer the mechanism, name the trade-off, and keep the change small.

| Push-back | Answer |
|---|---|
| "Spot assignment is O(n). Make it O(1)." | Already done: one **free-spot FIFO queue per SpotType**; `park` pops, `unpark` pushes — both O(1). Trade-off named in the prose: FIFO is lot-wide, so "first free on the lowest floor" needs a queue per (floor, type). |
| "Two cars park simultaneously." | The lot lock serializes the whole transaction; the concurrency test proves 8 racing gates land on **distinct** spots and never double-book. Finer granularity (per-type locks) is possible but unnecessary at gate throughput. |
| "Fee changes per hour of day / per demand." | That is why it is a Strategy — a new `FeePolicy` subclass, no edits to `ParkingLot`. Duration-based schemes (flat first hour, surcharge after N hours) fit the existing `(vtype, seconds)` signature; time-of-day or demand pricing needs a clock or lot state injected into the policy, or a wider interface. Name which context the rule needs. |
| "Electric charging spots?" | New `SpotType` + one line each in `fits` / `candidate_types`. The closed fit mapping keeps the change in one place, and the queues are keyed by each spot's `spot_type`, so they need no edit. |
| "Handicapped priority spots?" | That is **selection**, not **fit** — a permit holder may park anywhere. Add a `Spot` flag plus a `SpotSelector` Strategy, or a per-permit candidate ordering. Don't put it in `fits`. |
| "Pricing depends on the spot's floor." | The interface is deliberately spot-agnostic: `fee(vtype, seconds)` prices the *stay*. Widening it to take the `Ticket` (or the `Spot`) is the honest fix; a `SpotPricing` decorator that scales the result keeps existing policies untouched. Say which and why. |
| "How do you test a 90-minute stay?" | Inject the clock (`time.time` by default in Python, `NowSeconds` in C++; pass a fake in tests). No `sleep`, and the boundaries — 1 second, exactly 1 hour, 1 second over — become asserts. |
| "Why does `unpark` return the fee instead of a `Receipt`?" | It is the smallest thing that satisfies the prompt. A real system returns a receipt (fee, duration, spot, payment ref) and appends the closed ticket to an audit log; the open-ticket map is already keyed by plate, so that archive is a small addition. |
| "The process crashes between occupying the spot and writing the ticket." | Two non-atomic writes. In memory: order them so recovery is possible (spot first, ticket second; reconcile on reload). For real: a DB transaction. The invariant — every occupied spot has exactly one open ticket — is the thing to name. |
| "Make it handle 10,000 spots across 50 floors." | Allocation is O(1) regardless of size (queue pop). `available_spots` is O(candidate types), constant. `spot_index` and `tickets` are hash lookups. The contention point is the single lock, so sharding by `SpotType` (and the ticket map with it) is the scale-out; the data structures aren't the bottleneck. |

## Appendix: Full Runnable Source

The two runnable files are `lld/parking_lot.py` and `lld/parking_lot.cpp`. Run the Python file with `python3 lld/parking_lot.py`; build the C++ file with `g++ -std=c++17 -pthread lld/parking_lot.cpp -o /tmp/parking_lot && /tmp/parking_lot`. Both print `Parking lot self-test passed` once the assertions finish. The listings below are the exact file contents; Python first, then C++.

**Python**

```python
"""Parking Lot - classic LLD machine-coding problem.

Floors hold typed spots; free spots are indexed in per-type queues so park()
is O(1) instead of scanning every spot. A lot-level lock makes concurrent
park/unpark from multiple gates safe. Tickets carry the entry time (injectable
clock); fees use a per-type hourly rate (Strategy: swap without touching
ParkingLot).
"""
from __future__ import annotations

import math
import threading
import time
from collections import defaultdict, deque
from collections.abc import Callable
from dataclasses import dataclass
from enum import Enum


class SpotType(Enum):
    MOTORCYCLE = 1
    COMPACT = 2
    LARGE = 3


class VehicleType(Enum):
    MOTORCYCLE = 1
    CAR = 2
    TRUCK = 3

    def fits(self, spot_type: SpotType) -> bool:
        if self is VehicleType.MOTORCYCLE:
            return spot_type is SpotType.MOTORCYCLE
        if self is VehicleType.CAR:
            return spot_type in (SpotType.COMPACT, SpotType.LARGE)
        return spot_type is SpotType.LARGE   # truck

    # Which SpotTypes a vehicle can use, most-preferred first (for O(1) lookup).
    def candidate_types(self) -> list[SpotType]:
        if self is VehicleType.MOTORCYCLE:
            return [SpotType.MOTORCYCLE]
        if self is VehicleType.CAR:
            return [SpotType.COMPACT, SpotType.LARGE]
        return [SpotType.LARGE]


@dataclass
class Vehicle:
    vtype: VehicleType
    plate: str


@dataclass
class Spot:
    spot_id: str
    spot_type: SpotType
    vehicle: Vehicle | None = None


@dataclass
class Ticket:
    plate: str
    vtype: VehicleType
    spot_id: str
    entry_ts: float


class Floor:
    """Builds a floor's Spot objects; allocation lives in ParkingLot's queues."""

    def __init__(self, floor_no: int, counts: dict[SpotType, int]) -> None:
        self.floor_no = floor_no
        self.spots: list[Spot] = []
        for spot_type, n in counts.items():
            for i in range(n):
                self.spots.append(Spot(f"{floor_no}-{spot_type.name[0]}{i + 1}", spot_type))


class FeePolicy:
    """Strategy: hourly fee per vehicle type; partial hours round up."""

    RATES = {VehicleType.MOTORCYCLE: 2.0, VehicleType.CAR: 5.0, VehicleType.TRUCK: 8.0}

    def fee(self, vtype: VehicleType, seconds: float) -> float:
        hours = max(1, math.ceil(seconds / 3600))
        return hours * self.RATES[vtype]


class ParkingLot:
    def __init__(self, floors: list[Floor], fee_policy: FeePolicy | None = None,
                 clock: Callable[[], float] = time.time) -> None:
        self.floors = floors
        self.fee_policy = fee_policy or FeePolicy()
        self.clock = clock
        self.tickets: dict[str, Ticket] = {}       # plate -> ticket
        self.spot_index: dict[str, Spot] = {s.spot_id: s for f in floors for s in f.spots}
        # O(1) allocation: one FIFO queue of free spots per SpotType.
        self.free_queues: dict[SpotType, deque[Spot]] = defaultdict(deque)
        for f in floors:
            for spot in f.spots:
                self.free_queues[spot.spot_type].append(spot)
        self._lock = threading.Lock()

    def park(self, vehicle: Vehicle) -> Ticket:
        with self._lock:                             # serialize the whole transaction
            if vehicle.plate in self.tickets:
                raise ValueError(f"vehicle {vehicle.plate} is already parked")
            for spot_type in vehicle.vtype.candidate_types():
                queue = self.free_queues[spot_type]
                if queue:
                    spot = queue.popleft()           # O(1) - no floor scan
                    spot.vehicle = vehicle
                    ticket = Ticket(vehicle.plate, vehicle.vtype,
                                    spot.spot_id, self.clock())
                    self.tickets[vehicle.plate] = ticket
                    return ticket
            raise ValueError("parking lot is full")

    def unpark(self, plate: str) -> float:
        with self._lock:
            ticket = self.tickets.pop(plate, None)
            if ticket is None:
                raise ValueError(f"no ticket for {plate}")
            spot = self.spot_index[ticket.spot_id]
            spot.vehicle = None
            self.free_queues[spot.spot_type].append(spot)   # give the spot back
            return self.fee_policy.fee(ticket.vtype, self.clock() - ticket.entry_ts)

    def available_spots(self, vtype: VehicleType) -> int:
        with self._lock:
            return sum(len(self.free_queues[st]) for st in vtype.candidate_types())

    def occupant(self, spot_id: str) -> Vehicle | None:
        """Who is parked in `spot_id`? None if the spot is free."""
        with self._lock:
            return self.spot_index[spot_id].vehicle


if __name__ == "__main__":
    t = [1000.0]                       # fake clock (seconds)
    clock = lambda: t[0]

    floors = [
        Floor(0, {SpotType.MOTORCYCLE: 1, SpotType.COMPACT: 2, SpotType.LARGE: 1}),
        Floor(1, {SpotType.MOTORCYCLE: 1, SpotType.COMPACT: 1}),
    ]
    lot = ParkingLot(floors, clock=clock)

    car = Vehicle(VehicleType.CAR, "KA-01")
    bike = Vehicle(VehicleType.MOTORCYCLE, "KA-02")
    truck = Vehicle(VehicleType.TRUCK, "KA-03")

    # --- Fit rules drive allocation: each vehicle lands in its own type ---
    t1 = lot.park(car)                 # 0-C1 (first compact)
    t2 = lot.park(bike)                # 0-M1
    t3 = lot.park(truck)               # 0-L1 (only LARGE fits a truck)
    assert (t1.spot_id, t2.spot_id, t3.spot_id) == ("0-C1", "0-M1", "0-L1")
    # The ticket is the receipt: plate, type, spot, entry time.
    assert (t1.plate, t1.vtype, t1.spot_id, t1.entry_ts) == ("KA-01", VehicleType.CAR, "0-C1", 1000.0)
    assert lot.occupant("0-C1") == car
    assert lot.occupant("1-C1") is None

    # --- Free counts are per vehicle type, not per spot type ---
    assert lot.available_spots(VehicleType.CAR) == 2          # 0-C2 + 1-C1
    assert lot.available_spots(VehicleType.MOTORCYCLE) == 1   # 1-M1 only
    assert lot.available_spots(VehicleType.TRUCK) == 0        # the one LARGE is taken

    # --- Fee: 1.5h rounds UP to 2 hours; freed spot returns to the queue tail ---
    t[0] += 5400                       # 1.5 hours later
    assert lot.unpark("KA-01") == 10.0  # ceil(1.5) = 2 hours * $5
    assert lot.occupant("0-C1") is None
    assert lot.park(car).spot_id == "0-C2"       # freed spot goes to queue tail

    # --- Illegal states raise instead of returning a sentinel ---
    try:                                          # duplicate plate
        lot.park(Vehicle(VehicleType.CAR, "KA-01"))
        raise AssertionError("expected duplicate plate to fail")
    except ValueError:
        pass

    try:                                          # no LARGE spot left
        lot.park(Vehicle(VehicleType.TRUCK, "KA-09"))
        raise AssertionError("expected full-lot truck park to fail")
    except ValueError:
        pass

    try:                                          # unpark with no ticket
        lot.unpark("NO-SUCH-PLATE")
        raise AssertionError("expected unknown plate to fail")
    except ValueError:
        pass

    # --- Fee boundaries on a fresh lot: minimum one hour, partial rounds up ---
    t[0] = 1000.0
    fee_lot = ParkingLot([Floor(0, {SpotType.COMPACT: 2})], clock=clock)
    c1 = Vehicle(VehicleType.CAR, "F-01")
    c2 = Vehicle(VehicleType.CAR, "F-02")

    fee_lot.park(c1)
    t[0] += 1                                     # 1 second
    assert fee_lot.unpark("F-01") == 5.0          # minimum is one hour

    fee_lot.park(c1)
    t[0] += 3600                                  # exactly one hour
    assert fee_lot.unpark("F-01") == 5.0          # 1 hour, not 2

    fee_lot.park(c1)
    t[0] += 3601                                  # one second over
    assert fee_lot.unpark("F-01") == 10.0         # any fraction rounds up

    # --- Strategy seam: swap the policy, touch nothing else ---
    class FlatFirstHour(FeePolicy):
        """$4 flat for the first hour, then the standard hourly rate."""

        def fee(self, vtype: VehicleType, seconds: float) -> float:
            hours = max(1, math.ceil(seconds / 3600))
            return 4.0 + (hours - 1) * self.RATES[vtype]

    flat_lot = ParkingLot([Floor(0, {SpotType.COMPACT: 1})],
                          fee_policy=FlatFirstHour(), clock=clock)
    flat_lot.park(c2)
    t[0] += 3600
    assert flat_lot.unpark("F-02") == 4.0         # exactly one hour -> $4 flat
    flat_lot.park(c2)
    t[0] += 9000                                  # 2.5 hours -> 3 billable
    assert flat_lot.unpark("F-02") == 14.0        # 4 + 2 * $5

    # --- Concurrency: 8 gates race for 4 spots; no double-booking, no over-admit.
    # Fresh lot so the result can't depend on the tests above.
    t[0] = 5000.0
    race_lot = ParkingLot([Floor(0, {SpotType.COMPACT: 4})], clock=clock)
    gates = [Vehicle(VehicleType.CAR, f"G-{i:02d}") for i in range(8)]

    import concurrent.futures as futures

    with futures.ThreadPoolExecutor(max_workers=8) as ex:
        futs = [ex.submit(lambda v: (v.plate, race_lot.park(v).spot_id), v) for v in gates]
    parked: dict[str, str] = {}
    for fut in futs:
        try:
            plate, spot_id = fut.result()
            parked[plate] = spot_id
        except ValueError:
            pass                       # lot full for this gate - expected

    assert len(parked) == 4                       # 4 spots, 8 racers -> 4 winners
    assert len(set(parked.values())) == 4         # all landed on DISTINCT spots
    assert all(race_lot.occupant(sid) is not None for sid in parked.values())
    assert race_lot.available_spots(VehicleType.CAR) == 0

    try:                                          # lot is full for cars now
        race_lot.park(Vehicle(VehicleType.CAR, "KA-99"))
        raise AssertionError("expected full-lot car park to fail")
    except ValueError:
        pass

    print("Parking lot self-test passed")
```

**C++**

```cpp
// Parking Lot - classic LLD machine-coding problem (C++ twin of parking_lot.py).
// Floors hold typed spots; free spots are indexed in per-type queues so park()
// is O(1) instead of scanning every spot. A lot-level mutex makes concurrent
// park/unpark from multiple gates safe. Tickets carry the entry time
// (injectable clock); fees use a per-type hourly rate (Strategy: swap without
// touching ParkingLot).
#include <cassert>
#include <chrono>
#include <cmath>
#include <deque>
#include <functional>
#include <iostream>
#include <map>
#include <memory>
#include <mutex>
#include <optional>
#include <stdexcept>
#include <string>
#include <thread>
#include <unordered_map>
#include <utility>
#include <vector>

double NowSeconds() {
    using namespace std::chrono;
    return duration<double>(system_clock::now().time_since_epoch()).count();
}

enum class SpotType { Motorcycle, Compact, Large };
enum class VehicleType { Motorcycle, Car, Truck };

// Enum methods don't exist in C++, so VehicleType.fits becomes a free function.
bool fits(VehicleType v, SpotType s) {
    switch (v) {
        case VehicleType::Motorcycle: return s == SpotType::Motorcycle;
        case VehicleType::Car:        return s == SpotType::Compact || s == SpotType::Large;
        case VehicleType::Truck:      return s == SpotType::Large;
    }
    return false;
}

// Which SpotTypes a vehicle can use, most-preferred first (for O(1) lookup).
std::vector<SpotType> CandidateTypes(VehicleType v) {
    switch (v) {
        case VehicleType::Motorcycle: return {SpotType::Motorcycle};
        case VehicleType::Car:        return {SpotType::Compact, SpotType::Large};
        case VehicleType::Truck:      return {SpotType::Large};
    }
    return {};
}

std::string SpotCode(SpotType s) {
    switch (s) {
        case SpotType::Motorcycle: return "M";
        case SpotType::Compact:    return "C";
        case SpotType::Large:      return "L";
    }
    return "?";
}

struct Vehicle {
    VehicleType vtype;
    std::string plate;

    bool operator==(const Vehicle& other) const {
        return vtype == other.vtype && plate == other.plate;
    }
};

struct Spot {
    std::string spot_id;
    SpotType spot_type;
    std::optional<Vehicle> vehicle;   // by value: Vehicle is tiny
};

struct Ticket {
    std::string plate;
    VehicleType vtype;
    std::string spot_id;
    double entry_ts;
};

class FeePolicy {
public:
    virtual ~FeePolicy() = default;
    // Strategy: hourly fee per vehicle type; partial hours round up.
    virtual double fee(VehicleType vtype, double seconds) const {
        static const std::unordered_map<VehicleType, double> rates = {
            {VehicleType::Motorcycle, 2.0}, {VehicleType::Car, 5.0}, {VehicleType::Truck, 8.0}};
        int hours = std::max(1, static_cast<int>(std::ceil(seconds / 3600.0)));
        return hours * rates.at(vtype);
    }
};

class Floor {
public:
    int floor_no;
    std::vector<Spot> spots;

    Floor(int floor_no, const std::vector<std::pair<SpotType, int>>& counts)
        : floor_no(floor_no) {
        for (const auto& [spot_type, n] : counts)
            for (int i = 1; i <= n; ++i)
                spots.push_back({std::to_string(floor_no) + "-" + SpotCode(spot_type) +
                                     std::to_string(i),
                                 spot_type, std::nullopt});
    }
};

class ParkingLot {
public:
    ParkingLot(std::vector<Floor> floors,
               std::shared_ptr<FeePolicy> fee_policy = nullptr,
               std::function<double()> clock = NowSeconds)
        : floors_(std::move(floors)),
          fee_policy_(fee_policy ? std::move(fee_policy) : std::make_shared<FeePolicy>()),
          clock_(std::move(clock)) {
        for (auto& floor : floors_)
            for (auto& spot : floor.spots) {
                spot_index_[spot.spot_id] = &spot;      // stable: spots never reallocate
                free_queues_[spot.spot_type].push_back(&spot);   // O(1) allocation
            }
    }

    Ticket park(const Vehicle& vehicle) {
        std::lock_guard<std::mutex> lock(mutex_);   // serialize the whole transaction
        if (tickets_.count(vehicle.plate))
            throw std::invalid_argument("vehicle " + vehicle.plate + " is already parked");
        for (SpotType st : CandidateTypes(vehicle.vtype)) {
            auto& queue = free_queues_[st];
            if (!queue.empty()) {
                Spot* spot = queue.front();
                queue.pop_front();                  // O(1) - no floor scan
                spot->vehicle = vehicle;
                Ticket ticket{vehicle.plate, vehicle.vtype, spot->spot_id, clock_()};
                tickets_[vehicle.plate] = ticket;
                return ticket;
            }
        }
        throw std::invalid_argument("parking lot is full");
    }

    double unpark(const std::string& plate) {
        std::lock_guard<std::mutex> lock(mutex_);
        auto it = tickets_.find(plate);
        if (it == tickets_.end())
            throw std::invalid_argument("no ticket for " + plate);
        Ticket ticket = it->second;
        tickets_.erase(it);
        Spot* spot = spot_index_.at(ticket.spot_id);
        spot->vehicle.reset();
        free_queues_[spot->spot_type].push_back(spot);   // give the spot back
        return fee_policy_->fee(ticket.vtype, clock_() - ticket.entry_ts);
    }

    int available_spots(VehicleType vtype) const {
        std::lock_guard<std::mutex> lock(mutex_);
        int total = 0;
        for (SpotType st : CandidateTypes(vtype))
            if (free_queues_.count(st)) total += static_cast<int>(free_queues_.at(st).size());
        return total;
    }

    // Who is parked in `spot_id`? nullopt if the spot is free.
    std::optional<Vehicle> occupant(const std::string& spot_id) const {
        std::lock_guard<std::mutex> lock(mutex_);
        return spot_index_.at(spot_id)->vehicle;
    }

private:
    std::vector<Floor> floors_;
    std::shared_ptr<FeePolicy> fee_policy_;
    std::function<double()> clock_;
    std::unordered_map<std::string, Ticket> tickets_;       // plate -> ticket
    std::unordered_map<std::string, Spot*> spot_index_;     // spot_id -> spot
    std::map<SpotType, std::deque<Spot*>> free_queues_;     // per-type FIFO
    mutable std::mutex mutex_;
};

int main() {
    double t = 1000.0;                       // fake clock (seconds)
    auto clock = [&t] { return t; };

    std::vector<Floor> floors = {
        Floor(0, {{SpotType::Motorcycle, 1}, {SpotType::Compact, 2}, {SpotType::Large, 1}}),
        Floor(1, {{SpotType::Motorcycle, 1}, {SpotType::Compact, 1}}),
    };
    ParkingLot lot(std::move(floors), nullptr, clock);

    Vehicle car{VehicleType::Car, "KA-01"};
    Vehicle bike{VehicleType::Motorcycle, "KA-02"};
    Vehicle truck{VehicleType::Truck, "KA-03"};

    // --- Fit rules drive allocation: each vehicle lands in its own type ---
    Ticket t1 = lot.park(car);               // 0-C1 (first compact)
    Ticket t2 = lot.park(bike);              // 0-M1
    Ticket t3 = lot.park(truck);             // 0-L1 (only LARGE fits a truck)
    assert(t1.spot_id == "0-C1" && t2.spot_id == "0-M1" && t3.spot_id == "0-L1");
    // The ticket is the receipt: plate, type, spot, entry time.
    assert(t1.plate == "KA-01" && t1.vtype == VehicleType::Car &&
           t1.spot_id == "0-C1" && t1.entry_ts == 1000.0);
    assert(lot.occupant("0-C1") == car);
    assert(!lot.occupant("1-C1").has_value());

    // --- Free counts are per vehicle type, not per spot type ---
    assert(lot.available_spots(VehicleType::Car) == 2);          // 0-C2 + 1-C1
    assert(lot.available_spots(VehicleType::Motorcycle) == 1);   // 1-M1 only
    assert(lot.available_spots(VehicleType::Truck) == 0);        // the one LARGE is taken

    // --- Fee: 1.5h rounds UP to 2 hours; freed spot returns to the queue tail ---
    t += 5400;                               // 1.5 hours later
    assert(lot.unpark("KA-01") == 10.0);     // ceil(1.5) = 2 hours * $5
    assert(!lot.occupant("0-C1").has_value());
    // Freed spot goes to the queue tail -> FIFO hands out 0-C2 first
    assert(lot.park(car).spot_id == "0-C2");

    auto expect_throw = [](auto&& fn) {
        bool threw = false;
        try {
            fn();
        } catch (const std::invalid_argument&) {
            threw = true;
        }
        assert(threw);
    };

    // --- Illegal states raise instead of returning a sentinel ---
    expect_throw([&] { lot.park(Vehicle{VehicleType::Car, "KA-01"}); });   // duplicate plate
    expect_throw([&] { lot.park(Vehicle{VehicleType::Truck, "KA-09"}); }); // no LARGE left
    expect_throw([&] { lot.unpark("NO-SUCH-PLATE"); });                    // no ticket

    // --- Fee boundaries on a fresh lot: minimum one hour, partial rounds up ---
    t = 1000.0;
    ParkingLot fee_lot({Floor(0, {{SpotType::Compact, 2}})}, nullptr, clock);
    Vehicle c1{VehicleType::Car, "F-01"};
    Vehicle c2{VehicleType::Car, "F-02"};

    fee_lot.park(c1);
    t += 1;                                  // 1 second
    assert(fee_lot.unpark("F-01") == 5.0);   // minimum is one hour

    fee_lot.park(c1);
    t += 3600;                               // exactly one hour
    assert(fee_lot.unpark("F-01") == 5.0);   // 1 hour, not 2

    fee_lot.park(c1);
    t += 3601;                               // one second over
    assert(fee_lot.unpark("F-01") == 10.0);  // any fraction rounds up

    // --- Strategy seam: swap the policy, touch nothing else ---
    class FlatFirstHour : public FeePolicy {
    public:
        // $4 flat for the first hour, then the standard hourly rate.
        double fee(VehicleType vtype, double seconds) const override {
            static const std::unordered_map<VehicleType, double> rates = {
                {VehicleType::Motorcycle, 2.0}, {VehicleType::Car, 5.0},
                {VehicleType::Truck, 8.0}};
            int hours = std::max(1, static_cast<int>(std::ceil(seconds / 3600.0)));
            return 4.0 + (hours - 1) * rates.at(vtype);
        }
    };
    ParkingLot flat_lot({Floor(0, {{SpotType::Compact, 1}})},
                        std::make_shared<FlatFirstHour>(), clock);
    flat_lot.park(c2);
    t += 3600;
    assert(flat_lot.unpark("F-02") == 4.0);  // exactly one hour -> $4 flat
    flat_lot.park(c2);
    t += 9000;                               // 2.5 hours -> 3 billable
    assert(flat_lot.unpark("F-02") == 14.0); // 4 + 2 * $5

    // --- Concurrency: 8 gates race for 4 spots; no double-booking, no
    // over-admit. Fresh lot so the result can't depend on the tests above.
    t = 5000.0;
    ParkingLot race_lot({Floor(0, {{SpotType::Compact, 4}})}, nullptr, clock);
    std::vector<Vehicle> gates;
    for (int i = 0; i < 8; ++i)
        gates.push_back({VehicleType::Car, "G-" + std::to_string(i)});

    std::vector<Ticket> tickets;
    std::mutex tickets_mutex;
    auto worker = [&](const Vehicle& v) {
        try {
            Ticket ticket = race_lot.park(v);
            std::lock_guard<std::mutex> lock(tickets_mutex);
            tickets.push_back(ticket);
        } catch (const std::invalid_argument&) {
            // lot full for this gate - expected
        }
    };
    std::vector<std::thread> threads;
    for (const auto& v : gates) threads.emplace_back(worker, std::cref(v));
    for (auto& thread : threads) thread.join();

    assert(tickets.size() == 4);             // 4 spots, 8 racers -> 4 winners
    std::vector<std::string> ids;
    for (const auto& ticket : tickets) ids.push_back(ticket.spot_id);
    std::sort(ids.begin(), ids.end());
    assert(std::unique(ids.begin(), ids.end()) == ids.end());   // DISTINCT spots
    for (const auto& id : ids) assert(race_lot.occupant(id).has_value());
    assert(race_lot.available_spots(VehicleType::Car) == 0);

    expect_throw([&] { race_lot.park(Vehicle{VehicleType::Car, "KA-99"}); });   // lot full

    std::cout << "Parking lot self-test passed" << std::endl;
    return 0;
}
```
