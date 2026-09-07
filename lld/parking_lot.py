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
