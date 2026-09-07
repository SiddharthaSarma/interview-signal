# LLD Problem: Elevator System

> **📘 Part of [LLD Machine Coding Problems](lld-problems.md)** — the other worked problems, the answer skeleton, and interview Q&A live there.

**Prompt**: *"Design an elevator control system for a building. The system should handle multiple elevators, floor requests, and move elevators efficiently to service requests."*

## Clarifying Questions

Before touching classes, pin down the spec. This back-and-forth takes 1–3 minutes and is the difference between designing the right system and the one you invented. The four areas to cover: **core actions, error handling, boundaries, future extensions.**

> **You:** "How many elevators and floors? Configurable or fixed?"
>
> **Interviewer:** "3 elevators serving 10 floors (0–9). Fixed for now."
>
> *Scale changes complexity dramatically — 3 elevators is very different from 300.*

> **You:** "Is it a classic up/down hall call, or a destination-dispatch panel where you pick a floor and get assigned a car? Either way, how should the system decide which elevator to send?"
>
> **Interviewer:** "Keep it simple: classic up/down hall calls. The system should pick an elevator intelligently, but we can start straightforward."
>
> *So: two-button hall calls, and dispatch logic is in scope with flexibility on sophistication.*

> **You:** "Inside the elevator, can passengers select multiple destinations?"
>
> **Interviewer:** "Yes, they can press multiple floor buttons."
>
> *Elevators must handle multiple destination requests, not one at a time.*

> **You:** "Should we distinguish hall calls (which have a direction) from destination buttons inside (which don't)?"
>
> **Interviewer:** "Good thinking. Yes — hall calls specify direction; destinations just stop there."
>
> *This is the key modeling decision: two distinct request types. It drives the whole design.*

> **You:** "What about invalid requests — a floor that doesn't exist?"
>
> **Interviewer:** "Reject those clearly, return false, and don't let bad input break the system. Requesting the floor you're already on is a no-op."

> **You:** "Should we model capacity, weight limits, door mechanics, or emergency stops?"
>
> **Interviewer:** "No — keep it focused on scheduling and movement logic."
>
> *This question saves ~15 minutes of door state machines. Knowing what to explicitly exclude is as important as what to include.*

> **You:** "Are we building a **simulation** where I control time with a `step()` function, or the actual control software that talks to hardware?"
>
> **Interviewer:** "Simulation. Discrete time steps; advance one tick at a time."
>
> *This is the senior-level question. A real elevator has motor controllers, floor sensors firing interrupts, `onFloorReached()` callbacks — not `currentFloor++`. But LLD interviews are almost always simulations: abstract the hardware, control time yourself with `step()`, stay deterministic and testable. Ask this explicitly — it signals you understand the distinction.*

### Final Requirements

| In scope | Out of scope (say so out loud) |
|---|---|
| 3 elevators serving floors 0–9 | Weight capacity / passenger limits |
| Hall calls: `request(floor, type)` — the system dispatches the best car | Door open/close mechanics |
| Internal buttons: multiple destination floors per ride | Emergency stops |
| **Two request types**: hall calls carry direction (`PICKUP_UP` / `PICKUP_DOWN`); destinations don't (`DESTINATION`) | Dynamic floor/elevator configuration |
| Simulation with discrete `step()` ticks | UI / rendering |
| Concurrent pickup requests across floors | |
| Invalid floors rejected (`return false`); current-floor requests are a no-op | |

**Edge cases to name up front**: out-of-bounds floor; request for the current floor; a hall call whose direction doesn't match a passing car (the car must pass, not stop); two cars equally close; idle-with-requests (must pick a direction deterministically); stopping and reversing on the same tick.

## Core Entities and Relationships

Scan the requirements for nouns with behavior or state:

- **Floor** — seems important, but a floor doesn't maintain state or enforce rules; it's just a position. **Stays an integer**, not a class.
- **Request** — a hall call (floor + direction) or a destination (floor only). Does it need to be a class, or is a floor number enough? This is the pivotal decision, deferred until we see the movement logic.
- **Elevator** — maintains position, direction, and pending stops; enforces the movement rules. **Clear entity.**
- **ElevatorController / System** — receives hall calls, decides which elevator to dispatch, and owns the `step()` loop. **Clear entity.**

| Entity | Responsibility |
|---|---|
| **ElevatorSystem** | The orchestrator. Receives hall calls, picks the best elevator (Strategy), tells each car to advance. Doesn't know how a car moves. |
| **Elevator** | One car. Tracks current floor, direction, and the request set. Executes SCAN movement: move one floor, stop when appropriate, reverse when nothing is ahead. Doesn't know about other cars. |
| **Request** | A stop the car must make, with the *reason*: `PICKUP_UP`, `PICKUP_DOWN`, or `DESTINATION`. |

## Class Design

Nouns: *car, request, system, chooser*. Verbs: *request, press, step, choose, add_request*. Three decisions to narrate:

1. **SCAN is the scheduling discipline.** A car keeps a set of requests, serves all stops in its current direction, and reverses only when nothing remains ahead. This is what interviewers probe — "what if someone presses down while the car is going up?" The answer is the reversal rule, not "it turns around."
2. **Requests are direction-aware** — this is the design's spine. A car only *stops* for pickups matching its direction of travel (plus any destination). See "Good vs Great" below for why floor-only sets are wrong.
3. **The dispatch policy is a Strategy** (`ElevatorChooser`), and the system is a thin orchestrator: hall call → chooser → `car.add_request`. A tick-based `step()` makes everything deterministic — no sleeps, tests advance time.

### Bad Solution: Store Just Floor Numbers (`Set<Integer>`)

The simplest model is a set of floors to visit. It works — if multiple people want floor 7 for different reasons, you stop once. **But there's a problem.** A car at floor 5 going UP with stops at 7 and 8; someone on floor 7 presses DOWN. Floor 7 is already in the set, so nothing changes — the car stops at 7 going UP, and the passenger boards an UP car while wanting DOWN. They ride up to 8, then back down to 7. Confusing, and real passengers see the direction indicator — they'd be trapped in an awkward choice. Acceptable for a junior answer; not for a clean design.

### Great Solution: Request Class with Type

Model requests as `(floor, type)` where `type ∈ {PICKUP_UP, PICKUP_DOWN, DESTINATION}`, with `equals`/`hash` covering both fields. Now the car at 5 going UP with stops at 7 and 8 has `Request(7, PICKUP_DOWN)` queued. When it reaches 7 going UP, it checks for `Request(7, PICKUP_UP)` or `Request(7, DESTINATION)` — neither exists, so it **passes** floor 7, continues to 8, reverses, and stops at 7 going DOWN. The passenger sees a DOWN car and boards it. No confusion.

This is why `Request` is a class: direction-aware stopping. The cost is a small class plus equality — worth it.

**Why does direction need an `IDLE` state?** When a car has no requests it must not drift. An explicit `IDLE` handles the "no requests" case cleanly; candidates who try UP/DOWN only can't express "parked."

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

Runnable files: [lld/elevator_system.py](lld/elevator_system.py) · [lld/elevator_system.cpp](lld/elevator_system.cpp).

The two interesting methods are the dispatch (`choose`) and the movement (`step`). Both have a bad→good→great progression worth narrating before coding.

### Dispatch: three tiers

- **Bad — nearest elevator.** Pick the closest car regardless of direction. A car on floor 6 going DOWN gets sent to floor 5's UP call; thanks to direction-aware stops it won't pick up going down, so the passenger watches the *nearest* elevator pass them the wrong way. Correct but a poor experience.
- **Good — direction-aware.** Prefer a car moving toward the caller in the same direction; fall back to nearest idle, then any car. Still has a blind spot: a car at floor 3 going UP with a single stop at 4 looks like a match for a floor-7 UP call (going UP, below 7) — but it will reach 4, run out of stops, and reverse. The passenger waits for it to come all the way back.
- **Great — direction-aware + request-queue analysis.** Add `has_requests_at_or_beyond(floor, direction)`: does the car's committed queue actually take it to/past the requested floor before it reverses? The car committed only to 4 is *not* dispatched for 7 — the idle car is. The implementation below is the "great" version, and it's what the tests exercise.

### Movement: why SCAN

- **Bad — FIFO.** Service requests in arrival order: from floor 5 with stops at 8, 3, 7 you travel 8→3→7, constantly reversing. Feels random.
- **Good — nearest-first.** Always head to the closest stop: 5→3→7→8. Fewer reversals, but at floor 5 with stops both above (7, 8) and below (3), it sends you *down* to 3 first even though 7 is right above — a passenger at 7 watches you go the wrong way.
- **Great — SCAN.** Continue in your current direction, service all stops along the way, reverse only when nothing is ahead. From 5 going UP with stops at 3, 7, 8: sweep 7, 8, reverse, then 3. The key isn't absolute distance — it's **predictability**: the passenger at 7 sees you coming and you actually arrive. This is the same principle as disk-head scheduling, and it's what real elevator controllers do.

### The `step()` edge-case checklist

Present this out loud while implementing:

1. **Empty requests** → go `IDLE`, do nothing.
2. **IDLE with requests** → pick a direction deterministically (nearest request; tie-break lower floor). Never `set.iterator().next()` — set order is non-deterministic and breaks your simulation.
3. **Stop at current floor** → remove the served requests and **don't move this tick**. Forgetting the return makes the car move after stopping.
4. **No requests ahead** → reverse and **don't move this tick** (so the next tick can check for stops in the new direction).
5. **Move** → one floor in the current direction.

**Don't hardcode floor boundaries.** `has_requests_ahead` handles floor 0/9 naturally: on floor 9 going UP there's nothing above, so you reverse. Explicit `if (floor == 9) direction = DOWN` checks create bugs (e.g., forcing DOWN even when there's a stop at 9 itself).

**Travel vs stop are different.** `has_requests_ahead` looks for *any* request — the car must *travel* toward all requests, but only *stop* for direction-matching ones. The elevator passes a PICKUP_DOWN at floor 6 while going UP (that passenger boards on the return trip).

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

### Verification — tick-by-tick

Walk through a concrete scenario out loud; it catches logic bugs before the interviewer does.

**Car on floor 3, going UP, requests `Request(5, PICKUP_UP)` and `Request(7, DESTINATION)`:**

| Tick | Floor | Direction | What happens |
|---|---|---|---|
| 0 | 3 | UP | Not at a stop → move up |
| 1 | 4 | UP | Not at a stop → move up |
| 2 | 5 | UP | At floor 5 → serve `PICKUP_UP`, remove it. Requests still non-empty → **don't move** |
| 3 | 5 | UP | Not at a stop → move up |
| 4 | 6 | UP | Move up |
| 5 | 7 | UP | At floor 7 → serve `DESTINATION`, remove it. Requests empty → `IDLE`, don't move |
| 6 | 7 | IDLE | No requests → stay idle |

**Now someone on floor 2 presses DOWN.** The controller dispatches `Request(2, PICKUP_DOWN)`:

| Tick | Floor | Direction | What happens |
|---|---|---|---|
| 7 | 7 | IDLE | Requests non-empty → pick direction: nearest is 2 (below) → `DOWN`. Has requests ahead → move down |
| 8 | 6 | DOWN | Move down |
| 9 | 5 | DOWN | Move down |
| … | 2 | DOWN | Stop, serve `PICKUP_DOWN`, requests empty → `IDLE` |

Note the car doesn't start moving until tick 7 — the `IDLE` state is what makes this clean.

## Extensibility

These are the common follow-ups; explain how the classes adapt, don't necessarily code them.

1. **Express elevator / priority floors.** Don't add a `priority` field and a priority queue — that breaks the sweep-in-one-direction behavior. Better: an `is_express` flag on the car with a restricted `add_request` that only accepts floors {0, 5, 9}, and the dispatcher routes express-floor hall calls to it when idle. The `Request` class doesn't change at all.

2. **Cancel / undo a floor request.** Real elevators don't let you undo (a lit button signals a queued stop to others), but if asked: since all requests flow through `add_request`, add the inverse `remove_request(request)` — remove from the set. If it's already been served, it's a no-op; the movement logic doesn't change.

3. **Concurrent hall calls.** Two `request` calls can both see the same idle car and both dispatch to it; `step()` can also race with `add_request`. Two options: **lock** around both (simple, correct; hall calls block during `step`), or a **thread-safe queue** — `add_request` enqueues, `step()` drains the queue into the working set at the start of each tick (no lock, no contention, and it's still deterministic per tick).

4. **Dwell time / door timing.** `step()` moves one floor per tick; add a dwell counter at arrival before the next move. Small extension on the same state machine, not a redesign.

## What's Expected at Each Level

- **Junior** — model the basic entities, implement straightforward movement (nearest stop or simple up/down), handle invalid floors, and demonstrate a working simulation where you can request, press, and step. Bouncing back and forth inefficiently at first is OK; servicing all floors is the bar.
- **Mid-level** — correct "continue in one direction, reverse when clear" with minimal hints; the state machine clean (`IDLE` when empty, proper transitions); `step()` handles stop-don't-move, reverse-don't-move, idle-picks-direction. Reasonable dispatch (recognize nearest-elevator's flaws and discuss improvements). `ElevatorSystem` coordinates, `Elevator` owns movement.
- **Senior** — ask the simulation-vs-hardware clarifying question up front; tight entity design (stateless orchestrator, encapsulated movement); the direction-aware `Request` model and the three-tier dispatch with `has_requests_at_or_beyond`; proactively name the "does the queue actually extend past the floor" limitation and the immediate-dispatch-vs-queue tradeoff; sketch express elevators and concurrent hall calls without restructuring.

### Edge Cases & Follow-ups

| Push-back | Answer |
|---|---|
| "Your dispatch picks the nearest car — what if it's heading away?" | The chooser scores *direction + commitment first*: a car whose queue extends to/past the floor (tier 1) beats idle (tier 2) beats any car (tier 3), distance only as tie-break. |
| "A car is passing floor 6 going UP; someone presses DOWN at 6." | Direction-aware stop: the car *passes* 6 (it only stops for `PICKUP_UP`/`DESTINATION` going UP), reaches its top stop, reverses, and serves `PICKUP_DOWN` on the way back. That's the SCAN contract — state it out loud. |
| "What's the reversal rule exactly?" | A car reverses only when nothing is ahead in its current direction — checked after serving a stop and before moving. A DOWN request at floor 2 while the car climbs to 5 is served *after* it reaches 5, not immediately. |
| "Two cars tie on distance." | Deterministic tie-break: lower `car_id`. Worth saying you'd do this so tests are reproducible. |
| "Why not hardcode floor 0/9 boundaries?" | `has_requests_ahead` handles them naturally — on floor 9 going UP nothing is above, so you reverse. Explicit boundary checks create bugs (e.g., forcing DOWN when there's a stop at 9 itself). |
| "Idle with requests — which direction?" | Deterministic: nearest request, tie-break lower floor. Never `set.iterator().next()` — set order is non-deterministic and breaks the simulation. |
| "Why does the car not move on a stop tick?" | Stopping and moving in the same tick lets a car pass a floor it should stop at. Stop, then let the next tick decide move vs reverse. |
| "Make it handle 100 cars / 200 floors." | Requests are a `set` — O(1) add / O(1)-ish lookup; nearest-target is O(n) over requests or O(1) with min/max. The chooser is O(cars) per request, trivially parallelizable per region. SCAN doesn't scale worse with floors. |
