# LLD Problem: Elevator System

> **Part of [LLD Machine Coding Problems](lld-problems.md)** — the other worked problems, the answer skeleton, and interview Q&A live there.

**Prompt**: *"Design an elevator control system for a building. The system should handle multiple elevators, floor requests, and move elevators efficiently to service requests."*

## Clarifying Questions

Before touching classes, pin down the spec. This back-and-forth takes 1–3 minutes and is the difference between designing the right system and the one you invented. Four areas to cover: **core actions, error handling, boundaries, future extensions.**

> **You:** "How many elevators and floors should the system handle — configurable or fixed?"
>
> **Interviewer:** "3 elevators serving 10 floors (0–9). Fixed for now."
>
> *Takeaway: scale changes complexity dramatically — three cars is very different from three hundred, and "fixed for now" lets the defaults stay simple.*

> **You:** "Is this a classic up/down hall call, or a destination-dispatch panel where you pick a floor and get assigned a car? Either way, how should the system decide which elevator to send?"
>
> **Interviewer:** "Keep it simple: classic up/down hall calls. Pick an elevator intelligently, but start straightforward."
>
> *Takeaway: two-button hall calls are in scope, and dispatch sophistication is a knob you can turn — that is the seam to make swappable.*

> **You:** "Inside the elevator, can passengers select multiple destinations?"
>
> **Interviewer:** "Yes, they can press multiple floor buttons."
>
> *Takeaway: a car must service a set of destinations, not one trip at a time — the request queue is a real data structure.*

> **You:** "Should the system distinguish hall calls, which have a direction, from destination buttons inside the car, which do not?"
>
> **Interviewer:** "Good thinking. Yes — hall calls specify direction; destinations just stop there."
>
> *Takeaway: this is the key modeling decision — two request types in one `Request` model — and it drives both movement and dispatch.*

> **You:** "What about invalid requests — a floor that doesn't exist, or a request for the floor you're already on?"
>
> **Interviewer:** "Reject invalid floors clearly and return `false`; don't let bad input break the system. Requesting the floor you're already on is a no-op."
>
> *Takeaway: validation lives at the boundary. `add_request` owns the bounds check and returns a boolean instead of raising or corrupting state.*

> **You:** "Should the model cover capacity, weight limits, door mechanics, or emergency stops?"
>
> **Interviewer:** "No — keep it focused on scheduling and movement logic."
>
> *Takeaway: naming non-goals saves time and keeps a door state machine from eating the round. What you explicitly exclude matters as much as what you include.*

> **You:** "Is this a simulation where a `step()` call advances time one tick, or the actual control software that talks to hardware?"
>
> **Interviewer:** "Simulation. Discrete time steps; advance one tick at a time."
>
> *Takeaway: this is the senior-level question. A real controller has motor controllers, floor sensors, and callbacks; an LLD round wants time abstracted behind `step()` so the system stays deterministic and testable. Ask it explicitly — it signals you understand the difference.*

## Final Requirements

| In scope | Out of scope (say so out loud) |
|---|---|
| 3 elevators serving floors 0–9 | Weight capacity / passenger limits |
| Hall calls: `request(floor, type)` — the system dispatches the best car | Door open/close mechanics |
| Internal buttons: `press(car_id, destination)`, multiple destinations per ride | Emergency stops |
| **Two request types**: hall calls carry a direction (`PICKUP_UP` / `PICKUP_DOWN`); destinations do not (`DESTINATION`) | Dynamic floor or elevator configuration |
| Simulation with discrete `step()` ticks | UI / rendering |
| Concurrent pickup requests across floors | |
| Invalid floors rejected (`return false`); current-floor requests are a no-op | |

**Edge cases to name up front**: an out-of-bounds floor; a request for the current floor; a hall call whose direction does not match a passing car (the car must pass, not stop); two cars equally close; an idle car with requests (pick a direction deterministically); stopping and reversing on the same tick.

## Core Entities and Relationships

Scan the requirements for nouns that own state or behavior:

- **Floor** — seems important, but a floor doesn't maintain state or enforce rules; it is just a position. **It stays an integer** (`int`), not a class; the car's `min_floor` / `max_floor` carry the bounds.
- **Request** — a hall call (`floor` + direction) or a destination (`floor` only). Does it need to be a class, or is a floor number enough? This is the pivotal decision, deferred until the movement and dispatch rules are on the table.
- **Direction and RequestType** — nouns for closed sets. They own no mutable state, so they become enums: `Direction {UP, DOWN, IDLE}` and `RequestType {PICKUP_UP, PICKUP_DOWN, DESTINATION}`. `IDLE` exists so "parked" is expressible; `RequestType` exists so a stop carries its reason.
- **Elevator** — maintains position, direction, and pending stops; enforces the movement rules. **Clear entity.**
- **ElevatorChooser** — owns no mutable state, but it is the dispatch policy and the seam interviewers ask you to swap. **A class, not a method** — that is the Strategy decision.
- **ElevatorSystem** — receives hall calls, asks the chooser to pick a car, forwards internal presses, and owns the `step()` loop. **Clear entity.**

| Entity | Responsibility |
|---|---|
| **Request** | A stop the car must make, with the reason: `floor`, `type`, and `is_served_by(direction)`. Identity covers both fields: Python's frozen dataclass gives equality and hashing; C++ supplies `operator<` / `operator==` for `std::set`. |
| **Direction / RequestType** | Closed value sets: `UP`, `DOWN`, `IDLE`, and `PICKUP_UP`, `PICKUP_DOWN`, `DESTINATION`. `IDLE` is the parked state; `RequestType` is the reason for a stop. |
| **Elevator** | One car. Tracks `current_floor`, `direction`, and `requests`; validates and queues stops; answers `has_requests_ahead` and `has_requests_at_or_beyond`; runs SCAN in `step()`. Doesn't know about other cars or the chooser. |
| **ElevatorChooser** | Dispatch policy. `choose(cars, request)` buckets candidates into committed, idle, and any-car tiers, then picks the nearest with a `car_id` tie-break. Stateless and swappable. |
| **ElevatorSystem** | Orchestrator. Receives hall calls, delegates the pick to `chooser.choose(cars, request)`, forwards internal presses, and advances every car one tick. Doesn't know how a car moves. |

## Class Design

Nouns: `car`, `request`, `system`, `chooser`. Verbs: `request`, `press`, `step`, `choose`, `add_request`. Three decisions carry the design:

1. **SCAN is the scheduling discipline.** A car keeps a set of requests, serves all stops in its current direction, and reverses only when nothing remains ahead. Interviewers probe it with "what if someone presses down while the car is going up?" The answer is the reversal rule, stated precisely — not a hand-wave about turning around. This is the disk-head SCAN discipline applied to a building.
2. **Requests are direction-aware.** This is the design's spine. A car stops only for pickups matching its direction of travel, plus any destination. A set of floor numbers cannot express that; the Bad/Great comparison below shows what goes wrong.
3. **Dispatch is a Strategy and time is a tick.** `ElevatorChooser` holds the policy (`choose(cars, request)`); `ElevatorSystem` is a thin orchestrator: hall call → `chooser.choose` → `car.add_request`. `step()` makes everything deterministic — no sleeps, and tests advance time one tick at a time. This is the Strategy pattern in [OOP & Design Patterns](oop-design-patterns.md), and swapping the chooser without touching the cars is the open/closed idea in [SOLID Principles](solid-principles.md).

### Bad Solution: Store Just Floor Numbers

The simplest model is a set of floors to visit (`set[int]` in Python, `std::set<int>` in C++). It nearly works: if several people want floor 7 for different reasons, the car stops once. But a floor set loses the *reason* for the stop. Consider a car at floor 5 going UP with a destination at 8 and an earlier UP call at 7, so the set is `{7, 8}`. A passenger on floor 7 presses DOWN: 7 is already in the set, so nothing changes and the DOWN reason is lost. The car stops at 7 going UP; the UP passenger boards, and the DOWN passenger either lets it pass (the stop was wasted) or boards and presses a lower floor, riding up to 8 before coming back down. The same collapse happens when 7 is already queued as a destination: the `DESTINATION` and the `PICKUP_DOWN` are one entry, so serving the destination erases the hall call. If 7 was not in the set, the press adds it and the car still stops at 7 going UP on its way to 8; the set still cannot tell the car the passenger wanted DOWN. Acceptable for a junior answer; not for a clean design.

### Great Solution: Request Class with Type

Model each stop as `(floor, type)` where `type` is `PICKUP_UP`, `PICKUP_DOWN`, or `DESTINATION`; equality covers both fields, Python's frozen dataclass also hashes both so the value can live in a `set`, and C++ supplies `operator<` / `operator==` for `std::set`. Now take a car at floor 5 going UP with a destination at 8 and a `PICKUP_DOWN` at 7 queued. When it reaches 7 going UP, it checks for `Request(7, PICKUP_UP)` or `Request(7, DESTINATION)`; neither exists, so it passes floor 7, continues to 8, reverses, and stops at 7 going DOWN. The passenger sees a DOWN car and boards it. If a `DESTINATION` or `PICKUP_UP` at 7 also exists, the car stops there on the UP sweep for that request, but `Request(7, PICKUP_DOWN)` stays in the set and is served on the return. The reason for the stop survives in the queue, so the stop rule reduces to `is_served_by(direction)`.

This is why `Request` is a class: direction-aware stopping. The cost is a small value object plus equality; it is worth it.

**Why does direction need an `IDLE` state?** When a car has no requests it must not drift, and when a request arrives it must be able to pick a direction from the queue. An explicit `IDLE` expresses "parked / no active sweep" cleanly; candidates who model only `UP` and `DOWN` cannot express "no requests" and end up inventing a direction for an empty car.

### Bad Solution: Nearest Car

Pick the closest car and send it, regardless of where it is going. A car on floor 6 going DOWN is the nearest car to a floor-5 UP call; the chooser queues `Request(5, PICKUP_UP)` on it. Because stops are direction-aware, the car reaches floor 5 going DOWN and either passes the floor or flips direction there; the passenger watches the nearest elevator go past or turn around, and the pick-up happens only after the sweep is corrected. The call is eventually served, but the first impression is that the system sent the wrong car.

### Great Solution: Commitment-Aware Dispatch

Direction-aware dispatch is the good middle step: prefer a car in the caller's direction on the caller's side of the floor, then the nearest idle car, then any car. It fixes the wrong-way pick, but it still treats any same-direction car on the caller's side as a match, even when that car's current sweep ends before the caller's floor. Assigning the call to such a car extends a sweep that was already about to finish, and the nearest such car can beat an idle car that could be dedicated to the call.

The great fix adds `has_requests_at_or_beyond(floor, direction)`: do the car's committed stops take it to or past the requested floor before it reverses? Only stops the car will serve on this sweep count: `PICKUP_UP` or `DESTINATION` on an UP sweep, `PICKUP_DOWN` or `DESTINATION` on a DOWN sweep. The chooser now uses three tiers: **committed** (matching direction, at or before the caller's floor, with a served stop at or beyond it), then **idle** (nearest), then **any car** (nearest). Tiers first; inside the first non-empty tier, nearest to the caller wins and lower `car_id` breaks a distance tie. A committed car can beat an idle car that is closer, because tier order is checked before distance.

A same-direction car whose sweep does not reach the caller's floor falls to tier 3, so an idle car in tier 2 wins it: the self-test's second dispatch case has a car at floor 5 with direction UP and its only stop at 5; it is nearer to a floor-7 call than the idle car at floor 0, but it is not committed to 7, so the idle car gets the call. That is a deliberate policy choice, not a distance claim: the chooser prefers a car already heading past the caller, then an idle car with no sweep to disrupt, and only then falls back to any car — including extending an in-progress sweep or sending a car heading the wrong way. The limit is honest: the check only sees the current queue, and if no committed or idle car exists, the nearest any-car is the fallback.

### Bad Solution: FIFO

Service requests in arrival order. From floor 5 with stops queued at 8, 3, and 7, the car travels 8 → 3 → 7, reversing after every leg; the passenger at 7 waits through the whole zigzag, and the car wastes trips. It feels random.

### Great Solution: SCAN

The tempting middle step is nearest-first: always head to the closest stop. It makes fewer reversals than FIFO, but from floor 5 with stops at 4, 7, and 8 it heads down to 4 first (one floor away) even though 7 and 8 are above — the passenger at 7 watches the car go the wrong way. It optimizes distance when passengers care about direction and predictability.

SCAN continues in the current direction, services every stop along the way, and reverses only when nothing is ahead. From floor 5 going UP with stops at 4, 7, and 8: sweep 7 and 8, reverse, then 4. A passenger at 7 sees the car coming and the car actually arrives; the rider who pressed 8 is not dragged down to 4 first. The key is not absolute distance — it is predictability. This is the same principle as disk-head scheduling, and it is what real elevator controllers approximate.

```mermaid
classDiagram
    class Direction {
        <<enumeration>>
        UP
        DOWN
        IDLE
    }
    class RequestType {
        <<enumeration>>
        PICKUP_UP
        PICKUP_DOWN
        DESTINATION
    }
    class Request {
        +floor: int
        +type: RequestType
        +is_served_by(direction) bool
    }
    class Elevator {
        +car_id: int
        +min_floor: int
        +max_floor: int
        +current_floor: int
        +direction: Direction
        -requests: Set~Request~
        +add_request(request) bool
        +has_requests_ahead(direction) bool
        +has_requests_at_or_beyond(floor, direction) bool
        +step() void
    }
    class ElevatorChooser {
        +choose(cars, request) Elevator or None
    }
    class ElevatorSystem {
        +cars: List~Elevator~
        +chooser: ElevatorChooser
        +request(floor, type) bool
        +press(car_id, destination) bool
        +step() void
    }
    Request "1" --> "1" RequestType
    Request "1" --> "1" Direction : implies travel direction
    Elevator "1" o-- "1" Direction : has
    Elevator "1" o-- "0..*" Request : queues
    ElevatorSystem "1" o-- "1..*" Elevator : dispatches
    ElevatorSystem "1" o-- "1" ElevatorChooser : delegates dispatch
    ElevatorChooser ..> Elevator : picks
```

## Implementation

This section walks through four load-bearing mechanisms in the order to present them: the direction-aware `Request`, the commitment check, the three-tier `choose`, and the SCAN `step()`. Each is a focused Python/C++ pair trimmed from the runnable files; the complete, self-testing files are in [Appendix: Full Runnable Source](#appendix-full-runnable-source), and their paths are `lld/elevator_system.py` and `lld/elevator_system.cpp`. The prose uses Python's enum spelling (`IDLE`, `PICKUP_UP`); the C++ excerpts use scoped-enum names (`Direction::Idle`, `RequestType::PickupUp`).

### Direction-aware requests

`Request` carries `floor` and `type`; equality (and Python hashing) covers both fields, so `Request(7, PICKUP_UP)` and `Request(7, DESTINATION)` can sit in the same set. `is_served_by(direction)` answers the only question movement asks: does this car stop for this request on this sweep? `DESTINATION` is always served; `PICKUP_UP` only on an UP sweep; `PICKUP_DOWN` only on a DOWN sweep. Python adds a `direction` property (`UP` for `PICKUP_UP`, `DOWN` for `PICKUP_DOWN`, `UP` as the default for `DESTINATION`) because the chooser keys on it; C++ compares `type` directly in `IsServedBy` and in the chooser.

**Python**
```python
class Direction(Enum):
    UP = 1
    DOWN = -1
    IDLE = 0


class RequestType(Enum):
    PICKUP_UP = 1
    PICKUP_DOWN = 2
    DESTINATION = 3


@dataclass(frozen=True)
class Request:
    floor: int
    type: RequestType

    @property
    def direction(self) -> Direction:
        if self.type is RequestType.PICKUP_UP:
            return Direction.UP
        if self.type is RequestType.PICKUP_DOWN:
            return Direction.DOWN
        return Direction.UP

    def is_served_by(self, direction: Direction) -> bool:
        if self.type is RequestType.DESTINATION:
            return True
        return self.type is RequestType.PICKUP_UP and direction is Direction.UP or \
               self.type is RequestType.PICKUP_DOWN and direction is Direction.DOWN
```

**C++**
```cpp
enum class Direction { Up = 1, Down = -1, Idle = 0 };

enum class RequestType { PickupUp, PickupDown, Destination };

struct Request {
    int floor;
    RequestType type;

    bool operator<(const Request& other) const {
        return std::tie(floor, type) < std::tie(other.floor, other.type);
    }
    bool operator==(const Request& other) const {
        return floor == other.floor && type == other.type;
    }
};

bool IsServedBy(const Request& r, Direction dir) {
    if (r.type == RequestType::Destination) return true;
    if (r.type == RequestType::PickupUp) return dir == Direction::Up;
    return dir == Direction::Down;
}
```

### Commitment check

`has_requests_at_or_beyond(floor, direction)` is the difference between "moving the right way" and "actually going there." It scans the queue for a stop at or beyond `floor` in the current direction, but counts only stops this car will serve on this sweep: `PICKUP_UP` or `DESTINATION` on an UP sweep, `PICKUP_DOWN` or `DESTINATION` on a DOWN sweep. A `PICKUP_DOWN` at floor 8 does not commit an UP car — the car will pass it — while a `DESTINATION` at 8 does. The chooser calls this only for a car whose direction matches the caller's and that is positioned at or before the caller's floor (at or below for UP, at or above for DOWN); this helper is the "before it reverses" test.

**Python**
```python
    def has_requests_at_or_beyond(self, floor: int, direction: Direction) -> bool:
        """Will the committed stops take the car to/past floor before it reverses?"""
        for r in self.requests:
            if direction is Direction.UP and r.floor >= floor:
                if r.type in (RequestType.PICKUP_UP, RequestType.DESTINATION):
                    return True
            if direction is Direction.DOWN and r.floor <= floor:
                if r.type in (RequestType.PICKUP_DOWN, RequestType.DESTINATION):
                    return True
        return False
```

**C++**
```cpp
    bool has_requests_at_or_beyond(int floor, Direction dir) const {
        for (const auto& r : requests_) {
            if (dir == Direction::Up && r.floor >= floor) {
                if (r.type == RequestType::PickupUp || r.type == RequestType::Destination)
                    return true;
            }
            if (dir == Direction::Down && r.floor <= floor) {
                if (r.type == RequestType::PickupDown || r.type == RequestType::Destination)
                    return true;
            }
        }
        return false;
    }
```

### Three-tier dispatch

`choose(cars, request)` fills three buckets in one pass. A car moving in the caller's direction and positioned on the caller's side is committed (bucket 0) when `has_requests_at_or_beyond` returns true; otherwise it falls to the any-car bucket (bucket 2). Idle cars go to bucket 1, and cars moving the wrong way or already past the caller are bucket 2 as well. The first non-empty bucket wins. Inside that bucket, `min` picks the car with the smallest distance to the caller, with lower `car_id` breaking a distance tie. The tier order is why a committed car can beat a closer idle car, and why an idle car can beat a closer same-direction car whose sweep does not reach the caller; the distance ranking is why two idle cars are not equally good. `None` only occurs when there are no cars at all; `ElevatorSystem.request` propagates that as `False`.

At the system boundary, `request(floor, request_type)` rejects `DESTINATION` (hall calls only), builds a `Request`, asks the chooser, and returns `car.add_request(request)`; `press(car_id, destination)` queues a `DESTINATION` directly on `cars[car_id]`; `step()` advances every car once, and `run(ticks)` loops it.

**Python**
```python
    def choose(self, cars: list[Elevator], request: Request) -> Elevator | None:
        tiers: list[list[Elevator]] = [[], [], []]
        for car in cars:
            if car.direction is Direction.IDLE:
                tiers[1].append(car)
            elif car.direction is request.direction:
                if (request.direction is Direction.UP and car.current_floor <= request.floor) or \
                   (request.direction is Direction.DOWN and car.current_floor >= request.floor):
                    if car.has_requests_at_or_beyond(request.floor, request.direction):
                        tiers[0].append(car)
                    else:
                        tiers[2].append(car)
                else:
                    tiers[2].append(car)
            else:
                tiers[2].append(car)
        for tier in tiers:
            if tier:
                return min(tier, key=lambda c: (abs(c.current_floor - request.floor), c.car_id))
        return None
```

**C++**
```cpp
    virtual Elevator* choose(std::vector<Elevator>& cars, const Request& req) const {
        std::vector<Elevator*> tiers[3];
        for (auto& car : cars) {
            if (car.direction() == Direction::Idle) {
                tiers[1].push_back(&car);
            } else if (car.direction() == Direction::Up && req.type == RequestType::PickupUp) {
                if (car.current_floor() <= req.floor &&
                    car.has_requests_at_or_beyond(req.floor, Direction::Up))
                    tiers[0].push_back(&car);
                else
                    tiers[2].push_back(&car);
            } else if (car.direction() == Direction::Down && req.type == RequestType::PickupDown) {
                if (car.current_floor() >= req.floor &&
                    car.has_requests_at_or_beyond(req.floor, Direction::Down))
                    tiers[0].push_back(&car);
                else
                    tiers[2].push_back(&car);
            } else {
                tiers[2].push_back(&car);
            }
        }
        for (int t = 0; t < 3; ++t) {
            if (!tiers[t].empty()) {
                return *std::min_element(tiers[t].begin(), tiers[t].end(),
                    [&](Elevator* x, Elevator* y) {
                        int dx = std::abs(x->current_floor() - req.floor);
                        int dy = std::abs(y->current_floor() - req.floor);
                        if (dx != dy) return dx < dy;
                        return x->car_id() < y->car_id();
                    });
            }
        }
        return nullptr;
    }
```

### SCAN movement

`step()` is a five-case state machine, and the order is the design: an empty queue sets `IDLE` and returns; an `IDLE` car with a queue picks a direction deterministically; a served request at the current floor is removed and the car stays put; nothing ahead means flip direction and stay put; otherwise move exactly one floor. Stopping and reversing each consume a tick, which is what makes the Walkthrough trace unambiguous.

`served` is filtered by `is_served_by(direction)`, so a `PICKUP_DOWN` at the current floor stays queued on an UP sweep; C++ checks that inline with `IsServedBy`, while Python factors it into `_served_requests_at(current_floor)`. `has_requests_ahead` looks at every request type, because the car must travel toward a stop even when it will not serve it on this pass. A direction chosen from `IDLE` comes from `_pick_direction_from_idle` / `PickDirectionFromIdle`: nearest request, lower floor on a tie, `UP` if that floor is above, else `DOWN`.

**Python**
```python
    def step(self) -> None:
        if not self.requests:                     # nothing to do
            self.direction = Direction.IDLE
            return

        if self.direction is Direction.IDLE:      # pick a direction
            self._pick_direction_from_idle()

        served = self._served_requests_at(self.current_floor)
        if served:                                # stop here, don't move
            for r in served:
                self.requests.discard(r)
            if not self.requests:
                self.direction = Direction.IDLE
            return

        if not self.has_requests_ahead(self.direction):   # reverse, don't move
            self.direction = Direction.DOWN if self.direction is Direction.UP \
                else Direction.UP
            return

        if self.direction is Direction.UP:        # move one floor
            self.current_floor += 1
        else:
            self.current_floor -= 1
```

**C++**
```cpp
    void step() {
        if (requests_.empty()) { direction_ = Direction::Idle; return; }

        if (direction_ == Direction::Idle) PickDirectionFromIdle();

        // stop here, don't move
        bool stopped = false;
        for (auto it = requests_.begin(); it != requests_.end();) {
            if (it->floor == current_floor_ && IsServedBy(*it, direction_)) {
                it = requests_.erase(it);
                stopped = true;
            } else {
                ++it;
            }
        }
        if (stopped) {
            if (requests_.empty()) direction_ = Direction::Idle;
            return;
        }

        if (!has_requests_ahead(direction_)) {   // reverse, don't move
            direction_ = direction_ == Direction::Up ? Direction::Down : Direction::Up;
            return;
        }

        if (direction_ == Direction::Up) ++current_floor_;
        else --current_floor_;
    }
```

## Walkthrough

Walk through a concrete scenario out loud; it catches logic bugs before the interviewer does.

**Car on floor 3, going UP, with queued `Request(5, PICKUP_UP)` and `Request(7, DESTINATION)`:**

| Tick | Floor | Direction | What happens |
|---|---|---|---|
| 0 | 3 | UP | Not at a stop → move up |
| 1 | 4 | UP | Not at a stop → move up |
| 2 | 5 | UP | At floor 5 → serve `PICKUP_UP`, remove it. Queue still holds 7 → **don't move** |
| 3 | 5 | UP | Not at a stop → move up |
| 4 | 6 | UP | Not at a stop → move up |
| 5 | 7 | UP | At floor 7 → serve `DESTINATION`, remove it. Queue empty → `IDLE`, don't move |
| 6 | 7 | IDLE | No requests → stay idle |

Then a passenger on floor 2 presses DOWN. Suppose this car is the chosen idle car and receives `Request(2, PICKUP_DOWN)`:

| Tick | Floor | Direction | What happens |
|---|---|---|---|
| 7 | 7 | IDLE | Requests non-empty → pick direction: nearest is 2 (below) → `DOWN`. A stop is ahead → move down |
| 8 | 6 | DOWN | Not at a stop → move down |
| 9 | 5 | DOWN | Not at a stop → move down |
| 10 | 4 | DOWN | Not at a stop → move down |
| 11 | 3 | DOWN | Not at a stop → move down |
| 12 | 2 | DOWN | At floor 2 → serve `PICKUP_DOWN`, remove it. Queue empty → `IDLE`, don't move |
| 13 | 2 | IDLE | No requests → stay idle |

Note that tick 7 both picks the direction and moves; the car does not spend a separate tick choosing. It stayed parked through tick 6 and starts moving only once the request is in the queue.

What this trace makes visible:

- **Tick 2** — a stop consumes the tick: the car serves `PICKUP_UP` and stays on floor 5. The next tick decides whether to move or reverse.
- **Tick 5** — a `DESTINATION` is served in the direction the car is already traveling; when the queue empties, the car becomes `IDLE` instead of choosing a direction.
- **Tick 7** — an `IDLE` car with requests picks `DOWN` from the nearest request and moves in the same tick; an empty car stays parked (ticks 6 and 13).
- **The self-test's direction-aware case** — a `PICKUP_DOWN` queued at floor 6 while the car sweeps UP from 4 to 8 is passed on the UP sweep and served only after the car reverses at 8; the assertion checks that the request is still queued at floor 6 and is removed on the DOWN stop.

## Correctness and Concurrency

### Edge-case checklist

Present this out loud while implementing:

1. **Empty queue** → set `IDLE`, do nothing.
2. **`IDLE` with requests** → pick a direction deterministically: nearest request, lower floor on a tie. Never take an arbitrary element: Python `set` iteration order is not guaranteed, and C++ `std::set` is ordered by `(floor, type)`, so `begin()` is the lowest floor, not the nearest.
3. **Stop at the current floor** → remove only the requests `is_served_by(direction)` accepts, then **don't move this tick**. If the queue is now empty, set `IDLE`. Forgetting the return makes the car move after stopping.
4. **Nothing ahead** → flip direction and **don't move this tick**, so the next tick can check for stops in the new direction.
5. **Move** → one floor in the current direction.
6. **Validate at the boundary** → `add_request` returns `False` below `min_floor` or above `max_floor`, and `True` without queueing for the current floor. `ElevatorSystem.request` returns `False` for `DESTINATION` (hall calls only); `press` trusts `cars[car_id]` as a valid index, so validate a bad `car_id` before exposing it to a UI.
7. **Break ties deterministically** → within the first non-empty tier, lower `car_id` breaks an equal-distance tie. Say it out loud so the trace is reproducible.

**Don't hardcode floor boundaries.** `has_requests_ahead` handles floor 0 and floor 9 naturally: at floor 9 going UP nothing is above, and at floor 0 going DOWN nothing is below, so the car reverses when it has no request further in its current direction. Explicit `if floor == 9` checks can flip the direction before the stop check and skip a `PICKUP_UP` at 9 or a `PICKUP_DOWN` at 0, leaving it behind while the car serves lower floors.

**Travel and stop are different questions.** `has_requests_ahead` looks for any request in the current direction, so the car keeps moving toward stops it may serve only on the return pass; `is_served_by` decides which of those it stops for now. A `PICKUP_DOWN` queued at floor 6 while the car is going UP does not stop the car on the UP pass; the car continues to its top stop, reverses, and serves the call on the way back.

**The current-floor no-op is direction-blind.** `add_request` returns `True` without queueing whenever `request.floor == current_floor` — even when the car is at floor 6 heading UP and the call is `PICKUP_DOWN`. With a second idle car, the chooser's idle tier takes the call; with no alternative, the wrong-direction car is the fallback, and `request` reports `True` while the call is dropped. Name this boundary out loud. If the interviewer wants opposite-direction pickups at the current floor to survive, queue them for the return pass instead of treating the current floor as a no-op for mismatched directions.

**What the self-test proves.** The Python and C++ self-tests assert the same things: SCAN's visited-floor sequence from floor 0 with destination stops at 3, 5, and 7 is `[1, 2, 3, 3, 4, 5, 5, 6, 7, 7, 7, 7]`; a `PICKUP_DOWN` at floor 6 is still queued after the car passes 6 going UP and is removed only on the DOWN stop; `add_request` rejects 99 and -1 and returns `True` for the current floor; a committed UP car beats an available idle car for a floor-5 call; a car committed only to floor 5 loses a floor-7 UP call to the idle car even though it is nearer; `request(3, DESTINATION)` is `False`; and `press(0, 8)` followed by enough steps leaves car 0 at floor 8. The tier-1 setup puts the committed car nearest, so that assertion proves tier precedence rather than a far-committed win; the tier loop is what guarantees the farther case. The tests do not cover the opposite-direction current-floor case above, equal-distance ties, or concurrent callers — name those as known boundaries rather than claiming coverage.

### Concurrency

The runnable files are single-threaded on purpose: `step()` drives time, and neither `Elevator`, `ElevatorChooser`, nor `ElevatorSystem` takes a lock. That is the right reference model for a simulation, and it is the first thing to say when asked what breaks under concurrent hall calls.

**What can race:**

- `request` reads every car's `direction`, `current_floor`, and queue inside `choose`, then calls `car.add_request`. Two callers can both pick the same idle car, or one can pick a car whose state changes before its `add_request` runs. The decision is stale even when both requests end up queued.
- `request` and `press` mutate a car's `requests` set while another thread iterates it — in `has_requests_ahead`, `has_requests_at_or_beyond`, `_served_requests_at`, or the C++ erase loop in `step()`. In Python that can raise `RuntimeError: Set changed size during iteration`; in C++ it is undefined behavior. Two concurrent `step()` calls can also both advance the same car and race to erase the same request.
- The self-test is single-threaded: it proves determinism, not thread safety.

**The first fix is a coarse lock.** One mutex (`std::mutex` in C++, `threading.Lock` in Python) around `ElevatorSystem.request`, `press`, and the tick (`step()` or the whole `run()` loop) makes choose-and-queue atomic and stops call ingestion from interleaving with movement. The lock belongs on the system, not inside `Elevator.add_request`: the chooser reads direction, floor, and queue state across every car, and the selected car can change before `add_request` runs. A per-car lock protects only the final insertion and leaves the dispatch decision stale. For this simulation the coarse lock is the right first answer; the critical section is short, and it is easier to reason about than throughput here.

**The alternative is a tick queue.** `request` pushes a `(floor, type)` item onto a thread-safe queue; at the top of each `step()`, the system drains the queue, runs `choose` / `add_request`, then advances the cars. The lock covers only the queue, the simulation stays single-threaded, and ticks stay deterministic. The trade-off is the return value: `request` can no longer tell the caller that a car was chosen and queued now; it returns whether the call was accepted for the next tick, `press` needs the same decision, and a bounded queue needs a rejection policy. State which of the two you are proposing: the current synchronous boolean (`return car.add_request(request)`) fits the coarse lock, while the queue changes the contract.

## Extensibility

These are the common follow-ups; explain how the classes adapt, don't necessarily code them. Each one should be a small edit at a named seam — a restricted `add_request`, a new method on `Elevator`, a new `ElevatorChooser`, or an event hook — not a rewrite.

1. **Express elevator / priority floors.** Don't add a `priority` field and a priority queue to `Request` — that breaks the sweep-in-one-direction rule and makes ordering harder to reason about. Put a `served_floors` set (or an `is_express` flag) on the car instead: `add_request` rejects floors outside `{0, 5, 9}`, and the chooser filters out cars that cannot serve the caller's floor before filling tiers. `Request` and `step()` are untouched. Trade-off: with up/down hall calls the system does not know the passenger's destination before pickup, so a call at an express floor can still be a local trip; use express cars where the destination is known (destination dispatch) or for lobby-to-top patterns, and make that a policy decision in `choose`.

2. **Cancel / undo a floor request.** All requests flow through `add_request`, so the inverse is `remove_request(request)`: `discard` in Python, `erase` in C++. An already-served request is a no-op, and the movement logic is unchanged; if the removal empties the queue, the next `step()` sets `IDLE`. Trade-off: real elevators do not let you cancel a lit button because another passenger may be counting on that stop, so decide whether the product allows it, and whether removing the last request should skip the stop or still open the doors.

3. **Dwell time / door timing.** `step()` moves one floor per tick; add a `dwell_ticks` counter on `Elevator`. When a stop is served, set the counter and return; on later ticks a positive counter decrements and returns without moving, and the car resumes once it hits zero with its direction already set. Trade-off: one more variable and one more branch in the `step()` checklist, plus a rule for whether a new request at the current floor during dwell extends the stay.

4. **Destination dispatch.** The clarifying dialogue left this out of scope, but it is a clean extension. The panel gives the system a destination; the system picks a car for `(from_floor, to_floor)`, queues a `DESTINATION` at the origin (the pick-up) and at the destination, and lets SCAN service them. `RequestType.DESTINATION` already means "stop regardless of direction", so the queue and movement code need no new type; `ElevatorSystem.request`'s signature and the chooser's scoring do. Trade-off: the API changes from a two-button hall call to a destination call, the chooser can now group by destination and is harder to keep deterministic, and `PICKUP_UP` / `PICKUP_DOWN` become optional. This is how high-rise systems improve batch throughput.

5. **Capacity / weight limits.** The current model has no passenger count, so `step()` stops for every matching pick-up. Add `load` and `capacity` (plus weight, if asked) to `Elevator`; serve `DESTINATION` always, serve `PICKUP_*` only when there is room, and let the chooser deprioritize full cars for pick-ups. Trade-off: `is_served_by` now depends on car state, a full car's pick-up stays queued and must be caught on a later sweep, and tests need passenger flows rather than floor traces. That is why the round scopes it out; name it as a follow-up and keep the movement rules clean.

6. **Demand-aware or zoned dispatch.** A new `ElevatorChooser` is the clean seam: override `choose` to use zones, idle parking, or call-load estimates. Python already injects a chooser (`ElevatorSystem(cars, chooser=...)`); C++ `ElevatorSystem` owns an `ElevatorChooser` by value, so injecting a subclass means changing that member to a pointer/reference or adding a constructor parameter — the cars and the `choose` signature are untouched. Trade-off: a smarter chooser needs more state (traffic, zones, time of day), and the more it sees, the harder determinism and testing become; keep the three-tier chooser as the default and assert explicit tie-breaks in any replacement.

7. **Observability events.** Add a listener or event sink for dispatch, arrival, and stop events — the Observer pattern from [OOP & Design Patterns](oop-design-patterns.md). `ElevatorSystem.request` can emit a `Dispatched` event; `Elevator.step` can emit `Arrived` / `Stopped`. Trade-off: callbacks run inside `step()` on the simulation thread and can make ticks non-deterministic or slow if they do I/O; keep them side-effect-free or buffer events and drain them after the tick. This is how a UI, metrics, or a diagnostic log attaches without touching the movement code.

## What's Expected at Each Level

- **Junior** — model the basic entities, implement straightforward movement (nearest stop or simple up/down), reject invalid floors, and show a working simulation where you can request, press, and step. Bouncing back and forth inefficiently is fine at first; servicing every floor and keeping the simulation runnable is the bar.
- **Mid-level** — get "continue in one direction, reverse when clear" right with minimal hints; keep the state machine clean (`IDLE` when empty, proper transitions); make `step()` handle stop-don't-move, reverse-don't-move, and idle-picks-direction. Show reasonable dispatch, recognize nearest-elevator's flaws, and discuss the direction-aware improvement. `ElevatorSystem` coordinates; `Elevator` owns movement.
- **Senior** — ask the simulation-vs-hardware clarifying question up front; keep entity design tight (a thin orchestrator, encapsulated movement, a Strategy seam); explain the direction-aware `Request` model and the three-tier dispatch with `has_requests_at_or_beyond`; proactively name the limits ("does the queue actually extend past the floor?", the current-floor no-op, the idle-over-nearer-non-committed-car policy, and immediate dispatch versus draining calls at tick boundaries); and sketch express elevators, destination dispatch, and concurrent hall calls without restructuring.

## Follow-up Questions and Pushback

| Push-back | Answer |
|---|---|
| "Your dispatch picks the nearest car — what if it's heading away?" | The chooser ranks commitment before distance: a committed car moving the caller's way (tier 1) beats an idle car (tier 2) beats any car (tier 3). A same-direction car whose queue does not reach the caller, or that has already passed the caller's floor, falls to tier 3; it only wins when no better tier exists. Inside the first non-empty tier, nearest wins with lower `car_id` as the tie-break. |
| "A car is passing floor 6 going UP; someone presses DOWN at 6." | If the `PICKUP_DOWN` is queued before the car reaches 6, `is_served_by` makes the car pass 6 on the UP sweep, reach its top stop, reverse, and serve the call on the way back. Same-floor arrival is the sharp edge: `add_request` returns `True` without queueing when the call is for the current floor, so a lone car already at 6 heading UP accepts and drops the call; an idle alternative wins tier 2 over this tier-3 car. State the SCAN contract and this boundary out loud. |
| "What's the reversal rule exactly?" | A car reverses only when nothing is ahead in its current direction — checked after serving a stop and before moving. A `PICKUP_DOWN` at floor 2 queued while the car climbs to 5 is served after the car reaches 5 and reverses, not immediately. |
| "Two cars tie on distance." | Within the same tier, lower `car_id`; across tiers, tier order wins before distance. Say it out loud so the trace is reproducible. |
| "Why not hardcode floor 0/9 boundaries?" | `has_requests_ahead` handles them naturally: at floor 9 going UP nothing is above, and at floor 0 going DOWN nothing is below, so the car reverses. An explicit flip before the stop check can skip a `PICKUP_UP` at 9 or a `PICKUP_DOWN` at 0. |
| "Idle with requests — which direction?" | Deterministic: nearest request, lower floor on a tie; `UP` if that floor is above, else `DOWN`. Never take an arbitrary set element: Python `set` order is not guaranteed, and C++ `std::set` is ordered by `(floor, type)`, so `begin()` is the lowest floor, not the nearest. |
| "Why does the car not move on a stop tick?" | A stop consumes the tick: the car stays on the floor, removes the matching requests, and lets the next tick decide move vs reverse. Serving and moving in the same tick would leave the floor before the stop is complete and blur arrival from departure; when the queue empties, the car also has to become `IDLE` rather than keep moving. Reversal consumes a tick for the same reason. |
| "Make it handle 100 cars / 200 floors." | Requests are a set: O(1) average add in Python's hash set, O(log r) in C++'s `std::set`; scanning ahead or at-or-beyond is O(r), and `choose` is O(cars) over the fleet plus up to O(r) for each candidate's commitment check (O(cars × r) worst case). `step()` is O(r) per car in its queue scan and does not grow with the floor count. If chooser cost matters at that scale, partition cars into banks or regions; for the round, state the costs rather than over-engineering. |

## Appendix: Full Runnable Source

The complete, self-testing implementations are at `lld/elevator_system.py` and `lld/elevator_system.cpp`. Run the Python file with `python3 lld/elevator_system.py`; compile the C++ twin with `g++ -std=c++17 -O2 -o elevator_system lld/elevator_system.cpp && ./elevator_system`. Both print `Elevator system self-test passed` when every assertion holds.

**Python**
```python
"""Elevator System - classic LLD machine-coding problem.

SCAN scheduling with direction-aware stops: a car serves all stops in its
current direction, then reverses. Requests carry a type - PICKUP_UP /
PICKUP_DOWN (hall calls) or DESTINATION (button inside the car) - so a car
only stops for pickups matching its direction of travel. Dispatch uses three
tiers: committed (a car whose queued stops extend to/past the floor) > idle
(nearest) > any (nearest). Tick-based step() keeps the simulation
deterministic. The dispatch policy is a Strategy (swap ElevatorChooser
without touching the cars).
"""
from __future__ import annotations

from dataclasses import dataclass, field
from enum import Enum


class Direction(Enum):
    UP = 1
    DOWN = -1
    IDLE = 0


class RequestType(Enum):
    PICKUP_UP = 1      # hall call: passenger wants to go up
    PICKUP_DOWN = 2    # hall call: passenger wants to go down
    DESTINATION = 3    # button inside the car: stop regardless of direction


@dataclass(frozen=True)
class Request:
    """A stop the elevator must make, with the reason for stopping."""
    floor: int
    type: RequestType

    @property
    def direction(self) -> Direction:
        """Which travel direction this request is served in."""
        if self.type is RequestType.PICKUP_UP:
            return Direction.UP
        if self.type is RequestType.PICKUP_DOWN:
            return Direction.DOWN
        return Direction.UP   # DESTINATION: served in the car's current direction

    def is_served_by(self, direction: Direction) -> bool:
        """Should the car stop for this request when traveling `direction`?"""
        if self.type is RequestType.DESTINATION:
            return True
        return self.type is RequestType.PICKUP_UP and direction is Direction.UP or \
               self.type is RequestType.PICKUP_DOWN and direction is Direction.DOWN


class Elevator:
    def __init__(self, car_id: int, min_floor: int = 0, max_floor: int = 9,
                 current_floor: int = 0) -> None:
        self.car_id = car_id
        self.min_floor = min_floor
        self.max_floor = max_floor
        self.current_floor = current_floor
        self.direction = Direction.IDLE
        self.requests: set[Request] = set()

    def add_request(self, request: Request) -> bool:
        """Queue a stop. Returns False for out-of-bounds floors."""
        if request.floor < self.min_floor or request.floor > self.max_floor:
            return False
        if request.floor == self.current_floor:
            return True                       # already here: no-op
        self.requests.add(request)
        return True

    def has_requests_ahead(self, direction: Direction) -> bool:
        """Any request (of any type) in this travel direction?"""
        for r in self.requests:
            if direction is Direction.UP and r.floor > self.current_floor:
                return True
            if direction is Direction.DOWN and r.floor < self.current_floor:
                return True
        return False

    def has_requests_at_or_beyond(self, floor: int, direction: Direction) -> bool:
        """Dispatch helper: will the car's committed stops take it to/past
        `floor` before it reverses?"""
        for r in self.requests:
            if direction is Direction.UP and r.floor >= floor:
                if r.type in (RequestType.PICKUP_UP, RequestType.DESTINATION):
                    return True
            if direction is Direction.DOWN and r.floor <= floor:
                if r.type in (RequestType.PICKUP_DOWN, RequestType.DESTINATION):
                    return True
        return False

    def _pick_direction_from_idle(self) -> None:
        """Deterministic: nearest request wins; tie-break by lower floor."""
        nearest = min(self.requests, key=lambda r: (abs(r.floor - self.current_floor), r.floor))
        self.direction = Direction.UP if nearest.floor > self.current_floor else Direction.DOWN

    def _served_requests_at(self, floor: int) -> list[Request]:
        """Requests at `floor` the car should stop for in its current direction."""
        return [r for r in self.requests
                if r.floor == floor and r.is_served_by(self.direction)]

    def step(self) -> None:
        """Advance one tick: maybe stop, maybe reverse, else move one floor."""
        if not self.requests:                     # Case 1: nothing to do
            self.direction = Direction.IDLE
            return

        if self.direction is Direction.IDLE:      # Case 2: pick a direction
            self._pick_direction_from_idle()

        served = self._served_requests_at(self.current_floor)
        if served:                                # Case 3: stop here, don't move
            for r in served:
                self.requests.discard(r)
            if not self.requests:
                self.direction = Direction.IDLE
            return

        if not self.has_requests_ahead(self.direction):   # Case 4: reverse
            self.direction = Direction.DOWN if self.direction is Direction.UP \
                else Direction.UP
            return

        if self.direction is Direction.UP:        # Case 5: move one floor
            self.current_floor += 1
        else:
            self.current_floor -= 1


class ElevatorChooser:
    """Strategy: pick the car for a hall call. Three tiers:
    1. committed (stops extend to/past the floor, same direction)
    2. idle (nearest)
    3. any car (nearest)"""

    def choose(self, cars: list[Elevator], request: Request) -> Elevator | None:
        tiers: list[list[Elevator]] = [[], [], []]
        for car in cars:
            if car.direction is Direction.IDLE:
                tiers[1].append(car)
            elif car.direction is request.direction:
                if (request.direction is Direction.UP and car.current_floor <= request.floor) or \
                   (request.direction is Direction.DOWN and car.current_floor >= request.floor):
                    if car.has_requests_at_or_beyond(request.floor, request.direction):
                        tiers[0].append(car)
                    else:
                        tiers[2].append(car)
                else:
                    tiers[2].append(car)
            else:
                tiers[2].append(car)
        for tier in tiers:
            if tier:
                return min(tier, key=lambda c: (abs(c.current_floor - request.floor), c.car_id))
        return None


class ElevatorSystem:
    def __init__(self, cars: list[Elevator],
                 chooser: ElevatorChooser | None = None) -> None:
        self.cars = cars
        self.chooser = chooser or ElevatorChooser()

    def request(self, floor: int, request_type: RequestType) -> bool:
        """Hall call: dispatch the best car to pick up at `floor`."""
        if request_type is RequestType.DESTINATION:
            return False                          # hall calls only
        request = Request(floor, request_type)
        car = self.chooser.choose(self.cars, request)
        if car is None:
            return False
        return car.add_request(request)

    def press(self, car_id: int, destination: int) -> bool:
        """Internal button: this car must visit `destination`."""
        return self.cars[car_id].add_request(Request(destination, RequestType.DESTINATION))

    def step(self) -> None:
        for car in self.cars:
            car.step()

    def run(self, ticks: int) -> None:
        for _ in range(ticks):
            self.step()


if __name__ == "__main__":
    # --- SCAN: car serves all UP stops before reversing ---
    car = Elevator(0, current_floor=0)
    car.add_request(Request(7, RequestType.DESTINATION))
    car.add_request(Request(3, RequestType.DESTINATION))
    car.add_request(Request(5, RequestType.DESTINATION))
    visited: list[int] = []
    for _ in range(12):
        car.step()
        visited.append(car.current_floor)
    # 0->1->2->3(stop)->4->5(stop)->6->7(stop), then idle at 7
    assert visited == [1, 2, 3, 3, 4, 5, 5, 6, 7, 7, 7, 7]

    # --- Direction-aware stop: going UP, ignore a PICKUP_DOWN at this floor ---
    car3 = Elevator(2, current_floor=4)
    car3.add_request(Request(8, RequestType.DESTINATION))
    car3.add_request(Request(6, RequestType.PICKUP_DOWN))   # wants to go DOWN
    car3.step()                       # 4->5
    car3.step()                       # 5->6: PASSES floor 6 going UP, does NOT stop
    assert car3.current_floor == 6
    assert Request(6, RequestType.PICKUP_DOWN) in car3.requests   # still queued
    car3.step()                       # 6->7
    car3.step()                       # 7->8 (arrive; stop processed next tick)
    car3.step()                       # stop at 8 for DESTINATION
    assert car3.current_floor == 8 and Request(8, RequestType.DESTINATION) not in car3.requests
    car3.step()                       # reverse to DOWN
    car3.step()                       # 8->7
    car3.step()                       # 7->6 (arrive; stop processed next tick)
    car3.step()                       # stop at 6 for PICKUP_DOWN
    assert car3.current_floor == 6 and Request(6, RequestType.PICKUP_DOWN) not in car3.requests

    # --- Validation: reject out-of-bounds, no-op current floor ---
    assert car.add_request(Request(99, RequestType.DESTINATION)) is False
    assert car.add_request(Request(-1, RequestType.PICKUP_UP)) is False
    assert car.add_request(Request(car.current_floor, RequestType.DESTINATION)) is True

    # --- Dispatch tier 1: committed beats idle even when farther ---
    # b at 3, climbing (committed to 8); a idle at 0. Request 5 UP: b is
    # committed (stops at 8 >= 5) -> b wins over nearer idle a.
    a = Elevator(0, current_floor=0)
    b = Elevator(1, current_floor=3)
    b.add_request(Request(8, RequestType.DESTINATION))
    system = ElevatorSystem([a, b])
    system.step()                     # b: 3->4 going UP (direction now UP)
    assert b.direction is Direction.UP
    assert system.request(5, RequestType.PICKUP_UP) is True
    assert b.requests == {Request(8, RequestType.DESTINATION), Request(5, RequestType.PICKUP_UP)}

    # --- Dispatch tier 3: not committed -> falls to idle (nearest) ---
    # b committed only to 5 (not 7); request at 7 UP -> idle a wins.
    a2 = Elevator(0, current_floor=0)
    b2 = Elevator(1, current_floor=3)
    b2.add_request(Request(5, RequestType.DESTINATION))
    system2 = ElevatorSystem([a2, b2])
    system2.step()                    # b: 3->4 going UP
    system2.step()                    # b: 4->5 going UP
    assert b2.direction is Direction.UP and b2.current_floor == 5
    assert system2.request(7, RequestType.PICKUP_UP) is True
    assert a2.requests == {Request(7, RequestType.PICKUP_UP)}   # idle a won
    assert Request(7, RequestType.PICKUP_UP) not in b2.requests

    # --- Hall-call direction vs destination ---
    assert system2.request(3, RequestType.DESTINATION) is False   # hall calls only

    # --- Internal press + full trip ---
    system.press(0, 8)
    for _ in range(20):
        system.step()
    assert system.cars[0].current_floor == 8

    print("Elevator system self-test passed")
```

**C++**
```cpp
// Elevator System - classic LLD machine-coding problem (C++ twin of
// elevator_system.py).
// SCAN scheduling with direction-aware stops: a car serves all stops in its
// current direction, then reverses. Requests carry a type - PICKUP_UP /
// PICKUP_DOWN (hall calls) or DESTINATION (button inside the car) - so a car
// only stops for pickups matching its direction of travel. Dispatch uses
// three tiers: committed (a car whose queued stops extend to/past the floor)
// > idle (nearest) > any (nearest). Tick-based step() keeps the simulation
// deterministic. The dispatch policy is a Strategy.
#include <algorithm>
#include <cassert>
#include <iostream>
#include <limits>
#include <set>
#include <tuple>
#include <vector>

enum class Direction { Up = 1, Down = -1, Idle = 0 };

enum class RequestType { PickupUp, PickupDown, Destination };

struct Request {
    int floor;
    RequestType type;

    bool operator<(const Request& other) const {
        return std::tie(floor, type) < std::tie(other.floor, other.type);
    }
    bool operator==(const Request& other) const {
        return floor == other.floor && type == other.type;
    }
};

// Should the car stop for this request when traveling `direction`?
bool IsServedBy(const Request& r, Direction dir) {
    if (r.type == RequestType::Destination) return true;
    if (r.type == RequestType::PickupUp) return dir == Direction::Up;
    return dir == Direction::Down;   // PickupDown
}

class Elevator {
public:
    Elevator(int car_id, int min_floor = 0, int max_floor = 9, int current_floor = 0)
        : car_id_(car_id), min_floor_(min_floor), max_floor_(max_floor),
          current_floor_(current_floor) {}

    int current_floor() const { return current_floor_; }
    Direction direction() const { return direction_; }
    int car_id() const { return car_id_; }
    bool has_request(const Request& r) const { return requests_.count(r) > 0; }

    // Queue a stop. Returns false for out-of-bounds floors.
    bool add_request(const Request& r) {
        if (r.floor < min_floor_ || r.floor > max_floor_) return false;
        if (r.floor == current_floor_) return true;   // already here: no-op
        requests_.insert(r);
        return true;
    }

    // Any request (of any type) in this travel direction?
    bool has_requests_ahead(Direction dir) const {
        for (const auto& r : requests_) {
            if (dir == Direction::Up && r.floor > current_floor_) return true;
            if (dir == Direction::Down && r.floor < current_floor_) return true;
        }
        return false;
    }

    // Dispatch helper: will the car's committed stops take it to/past `floor`
    // before it reverses?
    bool has_requests_at_or_beyond(int floor, Direction dir) const {
        for (const auto& r : requests_) {
            if (dir == Direction::Up && r.floor >= floor) {
                if (r.type == RequestType::PickupUp || r.type == RequestType::Destination)
                    return true;
            }
            if (dir == Direction::Down && r.floor <= floor) {
                if (r.type == RequestType::PickupDown || r.type == RequestType::Destination)
                    return true;
            }
        }
        return false;
    }

    // Advance one tick: maybe stop, maybe reverse, else move one floor.
    void step() {
        if (requests_.empty()) { direction_ = Direction::Idle; return; }

        if (direction_ == Direction::Idle) PickDirectionFromIdle();

        // Stop for direction-matching requests at this floor; don't move.
        bool stopped = false;
        for (auto it = requests_.begin(); it != requests_.end();) {
            if (it->floor == current_floor_ && IsServedBy(*it, direction_)) {
                it = requests_.erase(it);
                stopped = true;
            } else {
                ++it;
            }
        }
        if (stopped) {
            if (requests_.empty()) direction_ = Direction::Idle;
            return;
        }

        if (!has_requests_ahead(direction_)) {   // reverse
            direction_ = direction_ == Direction::Up ? Direction::Down : Direction::Up;
            return;
        }

        if (direction_ == Direction::Up) ++current_floor_;
        else --current_floor_;
    }

private:
    // Deterministic: nearest request wins; tie-break by lower floor.
    void PickDirectionFromIdle() {
        auto nearest = requests_.begin();
        for (auto it = requests_.begin(); it != requests_.end(); ++it) {
            int d = std::abs(it->floor - current_floor_);
            int dn = std::abs(nearest->floor - current_floor_);
            if (d < dn || (d == dn && it->floor < nearest->floor)) nearest = it;
        }
        direction_ = nearest->floor > current_floor_ ? Direction::Up : Direction::Down;
    }

    int car_id_;
    int min_floor_, max_floor_;
    int current_floor_;
    Direction direction_ = Direction::Idle;
    std::set<Request> requests_;
};

// Strategy: pick the car for a hall call. Three tiers:
// 1. committed (stops extend to/past the floor, same direction)
// 2. idle (nearest)
// 3. any car (nearest)
class ElevatorChooser {
public:
    virtual ~ElevatorChooser() = default;
    virtual Elevator* choose(std::vector<Elevator>& cars, const Request& req) const {
        std::vector<Elevator*> tiers[3];
        for (auto& car : cars) {
            if (car.direction() == Direction::Idle) {
                tiers[1].push_back(&car);
            } else if (car.direction() == Direction::Up && req.type == RequestType::PickupUp) {
                if (car.current_floor() <= req.floor &&
                    car.has_requests_at_or_beyond(req.floor, Direction::Up))
                    tiers[0].push_back(&car);
                else
                    tiers[2].push_back(&car);
            } else if (car.direction() == Direction::Down && req.type == RequestType::PickupDown) {
                if (car.current_floor() >= req.floor &&
                    car.has_requests_at_or_beyond(req.floor, Direction::Down))
                    tiers[0].push_back(&car);
                else
                    tiers[2].push_back(&car);
            } else {
                tiers[2].push_back(&car);
            }
        }
        for (int t = 0; t < 3; ++t) {
            if (!tiers[t].empty()) {
                return *std::min_element(tiers[t].begin(), tiers[t].end(),
                    [&](Elevator* x, Elevator* y) {
                        int dx = std::abs(x->current_floor() - req.floor);
                        int dy = std::abs(y->current_floor() - req.floor);
                        if (dx != dy) return dx < dy;
                        return x->car_id() < y->car_id();
                    });
            }
        }
        return nullptr;
    }
};

class ElevatorSystem {
public:
    explicit ElevatorSystem(std::vector<Elevator> cars)
        : cars_(std::move(cars)) {}

    // Hall call: dispatch the best car to pick up at `floor`.
    bool request(int floor, RequestType type) {
        if (type == RequestType::Destination) return false;   // hall calls only
        Elevator* car = chooser_.choose(cars_, Request{floor, type});
        if (!car) return false;
        return car->add_request({floor, type});
    }

    // Internal button: this car must visit `destination`.
    bool press(int car_id, int destination) {
        return cars_[car_id].add_request({destination, RequestType::Destination});
    }

    void step() {
        for (auto& car : cars_) car.step();
    }

    void run(int ticks) {
        for (int i = 0; i < ticks; ++i) step();
    }

    std::vector<Elevator>& cars() { return cars_; }

private:
    std::vector<Elevator> cars_;
    ElevatorChooser chooser_;
};

int main() {
    // --- SCAN: car serves all UP stops before reversing ---
    Elevator car(0, 0, 9, 0);
    car.add_request({7, RequestType::Destination});
    car.add_request({3, RequestType::Destination});
    car.add_request({5, RequestType::Destination});
    std::vector<int> visited;
    for (int i = 0; i < 12; ++i) {
        car.step();
        visited.push_back(car.current_floor());
    }
    // 0->1->2->3(stop)->4->5(stop)->6->7(stop), then idle at 7
    assert(visited == std::vector<int>({1, 2, 3, 3, 4, 5, 5, 6, 7, 7, 7, 7}));

    // --- Direction-aware stop: going UP, ignore a PICKUP_DOWN at this floor ---
    Elevator car3(2, 0, 9, 4);
    car3.add_request({8, RequestType::Destination});
    car3.add_request({6, RequestType::PickupDown});
    car3.step();                 // 4->5
    car3.step();                 // 5->6: PASSES floor 6 going UP, does NOT stop
    assert(car3.current_floor() == 6);
    assert(car3.has_request({6, RequestType::PickupDown}));   // still queued
    car3.step();                 // 6->7
    car3.step();                 // 7->8 (arrive; stop processed next tick)
    car3.step();                 // stop at 8 for DESTINATION
    assert(car3.current_floor() == 8 && !car3.has_request({8, RequestType::Destination}));
    car3.step();                 // reverse to DOWN
    car3.step();                 // 8->7
    car3.step();                 // 7->6 (arrive; stop processed next tick)
    car3.step();                 // stop at 6 for PICKUP_DOWN
    assert(car3.current_floor() == 6 && !car3.has_request({6, RequestType::PickupDown}));

    // --- Validation: reject out-of-bounds, no-op current floor ---
    assert(!car.add_request({99, RequestType::Destination}));
    assert(!car.add_request({-1, RequestType::PickupUp}));
    assert(car.add_request({car.current_floor(), RequestType::Destination}));

    // --- Dispatch tier 1: committed beats idle even when farther ---
    Elevator a(0, 0, 9, 0);
    Elevator b(1, 0, 9, 3);
    b.add_request({8, RequestType::Destination});
    ElevatorSystem system({a, b});
    system.step();               // b: 3->4 going UP
    assert(system.cars()[1].direction() == Direction::Up);
    assert(system.request(5, RequestType::PickupUp));
    // b is committed (stops at 8 >= 5) -> b gets it, not nearer idle a
    assert(system.cars()[1].has_request({5, RequestType::PickupUp}));

    // --- Dispatch tier 3: not committed -> falls to idle (nearest) ---
    Elevator a2(0, 0, 9, 0);
    Elevator b2(1, 0, 9, 3);
    b2.add_request({5, RequestType::Destination});
    ElevatorSystem system2({a2, b2});
    system2.step();              // b: 3->4 going UP
    system2.step();              // b: 4->5 going UP
    assert(system2.cars()[1].direction() == Direction::Up &&
           system2.cars()[1].current_floor() == 5);
    assert(system2.request(7, RequestType::PickupUp));
    assert(system2.cars()[0].has_request({7, RequestType::PickupUp}));   // idle a won
    assert(!system2.cars()[1].has_request({7, RequestType::PickupUp}));

    // --- Hall-call direction vs destination ---
    assert(!system2.request(3, RequestType::Destination));   // hall calls only

    // --- Internal press + full trip ---
    system.press(0, 8);
    system.run(20);
    assert(system.cars()[0].current_floor() == 8);

    std::cout << "Elevator system self-test passed" << std::endl;
    return 0;
}
```
