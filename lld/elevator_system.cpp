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
