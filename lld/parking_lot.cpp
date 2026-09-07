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
