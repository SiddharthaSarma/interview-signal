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
