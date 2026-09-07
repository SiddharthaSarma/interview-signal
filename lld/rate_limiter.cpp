// Rate Limiter - token bucket + sliding window (C++ twin of rate_limiter.py).
// Both algorithms share one interface, allow() -> bool, with an injectable
// clock, and are thread-safe (a mutex guards every mutation). ClientRateLimiter
// keeps ONE limiter per client in a bounded LRU cache so a flood of unique
// client IDs cannot leak memory, and is itself thread-safe.
#include <algorithm>
#include <cassert>
#include <chrono>
#include <deque>
#include <functional>
#include <iostream>
#include <list>
#include <memory>
#include <mutex>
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

// One limiter instance governs ONE client.
class Algorithm {
public:
    virtual ~Algorithm() = default;
    virtual bool allow() = 0;
    // Seconds until the next request could be allowed. 0.0 if allowed now.
    virtual double retry_after() = 0;
};

// Bucket holds up to `capacity` tokens, refilled at `refill_rate`/sec.
class TokenBucket : public Algorithm {
public:
    TokenBucket(int capacity, double refill_rate,
                std::function<double()> clock = NowSeconds)
        : capacity_(capacity), refill_rate_(refill_rate), clock_(std::move(clock)),
          tokens_(capacity), last_ts_(clock_()) {
        if (capacity <= 0 || refill_rate <= 0)
            throw std::invalid_argument("capacity and refill_rate must be positive");
    }

    bool allow() override {
        std::lock_guard<std::mutex> lock(mutex_);   // protect tokens/last_ts
        advance(clock_());
        if (tokens_ >= 1.0) {
            tokens_ -= 1.0;
            return true;
        }
        return false;
    }

    // How long until one token has refilled.
    double retry_after() override {
        std::lock_guard<std::mutex> lock(mutex_);
        advance(clock_());
        if (tokens_ >= 1.0) return 0.0;
        return (1.0 - tokens_) / refill_rate_;
    }

private:
    // Refill for elapsed time. Caller holds the lock.
    void advance(double now) {
        // A clock that jumps backward (NTP correction) must not mint tokens:
        // clamp the refill, but still re-anchor so the next advance is honest.
        double elapsed = std::max(0.0, now - last_ts_);
        tokens_ = std::min(static_cast<double>(capacity_), tokens_ + elapsed * refill_rate_);
        last_ts_ = now;
    }

    int capacity_;
    double refill_rate_;
    std::function<double()> clock_;
    double tokens_;
    double last_ts_;
    std::mutex mutex_;
};

// Exact: at most `max_requests` inside any `window_seconds` span.
class SlidingWindowLog : public Algorithm {
public:
    SlidingWindowLog(int max_requests, double window_seconds,
                     std::function<double()> clock = NowSeconds)
        : max_requests_(max_requests), window_seconds_(window_seconds),
          clock_(std::move(clock)) {
        if (max_requests <= 0 || window_seconds <= 0)
            throw std::invalid_argument("max_requests and window_seconds must be positive");
    }

    bool allow() override {
        std::lock_guard<std::mutex> lock(mutex_);   // protect the log deque
        double now = clock_();
        prune(now);
        if (static_cast<int>(log_.size()) < max_requests_) {
            log_.push_back(now);
            return true;
        }
        return false;
    }

    // How long until the oldest entry slides out of the window.
    double retry_after() override {
        std::lock_guard<std::mutex> lock(mutex_);
        double now = clock_();
        prune(now);
        if (static_cast<int>(log_.size()) < max_requests_) return 0.0;
        return std::max(0.0, log_.front() + window_seconds_ - now);
    }

private:
    // Drop entries that have slid out of the window. Caller holds the lock.
    void prune(double now) {
        double cutoff = now - window_seconds_;
        // `<= cutoff` (not `<`): an entry exactly one window old is already out,
        // which is what makes "2 per 10s" allow a 3rd request exactly at t+10.
        while (!log_.empty() && log_.front() <= cutoff) log_.pop_front();
    }

    int max_requests_;
    double window_seconds_;
    std::function<double()> clock_;
    std::deque<double> log_;
    std::mutex mutex_;
};

// Facade: one limiter per client, in a bounded LRU (max_clients).
// A plain map would grow forever under a flood of unique client IDs; the LRU
// evicts the least-recently-active client once the cap is hit.
class ClientRateLimiter {
public:
    explicit ClientRateLimiter(std::function<std::unique_ptr<Algorithm>()> factory,
                               size_t max_clients = 10000)
        : factory_(std::move(factory)), max_clients_(max_clients) {}

    bool allow(const std::string& client_id) {
        std::lock_guard<std::mutex> lock(mutex_);
        return get(client_id)->allow();
    }

    // Seconds until `client_id` may retry (0.0 if it can go now).
    double retry_after(const std::string& client_id) {
        std::lock_guard<std::mutex> lock(mutex_);
        return get(client_id)->retry_after();
    }

    size_t size() const {
        std::lock_guard<std::mutex> lock(mutex_);
        return limiters_.size();
    }

private:
    // Fetch-or-create a client's limiter. Caller holds the lock.
    Algorithm* get(const std::string& client_id) {
        auto it = index_.find(client_id);
        if (it == index_.end()) {
            if (limiters_.size() >= max_clients_) {
                // Evict the least-recently-used client limiter. All three
                // structures must drop it: the LRU list, the index, AND the
                // owning map - erasing only the first two leaks the limiter.
                const std::string& oldest = lru_.back();
                limiters_.erase(oldest);
                index_.erase(oldest);
                lru_.pop_back();
            }
            limiters_[client_id] = factory_();
            lru_.push_front(client_id);
            index_[client_id] = lru_.begin();
            return limiters_[client_id].get();
        }
        // Mark as recently used: splice to the front of the LRU list.
        lru_.splice(lru_.begin(), lru_, it->second);
        return limiters_[client_id].get();
    }

    std::function<std::unique_ptr<Algorithm>()> factory_;
    size_t max_clients_;
    std::list<std::string> lru_;                          // front = most recent
    std::unordered_map<std::string, std::list<std::string>::iterator> index_;
    std::unordered_map<std::string, std::unique_ptr<Algorithm>> limiters_;
    mutable std::mutex mutex_;
};

int main() {
    double t = 100.0;
    auto clock = [&t] { return t; };

    // --- Token bucket: bursts up to capacity, then refills over time ---
    TokenBucket bucket(3, 1.0, clock);
    assert(bucket.allow() == true);       // burst
    assert(bucket.allow() == true);
    assert(bucket.allow() == true);
    assert(bucket.allow() == false);      // empty
    t += 2.0;                             // 2 seconds -> 2 tokens refilled
    assert(bucket.allow() == true);
    assert(bucket.allow() == true);
    assert(bucket.allow() == false);      // drained again

    // --- Refill is capped at capacity (idle bucket can't hoard tokens) ---
    TokenBucket b2(2, 10.0, clock);
    assert(b2.allow() == true);
    assert(b2.allow() == true);
    t += 100.0;                           // long idle -> would mint 1000 tokens
    assert(b2.allow() == true);
    assert(b2.allow() == true);
    assert(b2.allow() == false);          // capped at 2

    // --- retry_after: maps straight onto HTTP 429 + Retry-After ---
    TokenBucket b3(1, 2.0, clock);        // 1 token / 0.5s
    assert(b3.allow() == true);
    assert(b3.retry_after() == 0.5);
    t += 0.5;
    assert(b3.retry_after() == 0.0);      // refilled -> may go now
    assert(b3.allow() == true);

    // --- Backward clock jump must not mint tokens (NTP correction) ---
    TokenBucket b4(1, 1.0, clock);
    assert(b4.allow() == true);           // drained
    assert(b4.allow() == false);
    t -= 500.0;                           // clock jumps backward 500s
    assert(b4.allow() == false);          // clamped: no free tokens

    // --- Sliding window log: exact, and the boundary is inclusive ---
    SlidingWindowLog window(2, 10.0, clock);
    assert(window.allow() == true);
    t += 1.0;
    assert(window.allow() == true);
    assert(window.allow() == false);      // window full
    t += 9.0;                             // first request is now exactly 10s old
    assert(window.allow() == true);       // oldest slid out (<= cutoff, not <)
    assert(window.retry_after() == 1.0);  // 1s until the t+1 entry expires
    t += 1.0;
    assert(window.retry_after() == 0.0);

    // --- Window is a true sliding span, not a fixed bucket ---
    t = 100.0;
    SlidingWindowLog w2(2, 10.0, clock);
    assert(w2.allow() == true);           // t=100
    t = 105.0;
    assert(w2.allow() == true);           // t=105
    t = 109.9;
    assert(w2.allow() == false);          // both still inside the span
    t = 110.0;
    assert(w2.allow() == true);           // t=100 entry is 10s old -> out

    // --- Invalid configuration is rejected at construction ---
    auto expect_throw = [](auto&& fn) {
        bool threw = false;
        try {
            fn();
        } catch (const std::invalid_argument&) {
            threw = true;
        }
        assert(threw);
    };
    expect_throw([&] { TokenBucket(0, 1.0, clock); });
    expect_throw([&] { TokenBucket(3, 0.0, clock); });
    expect_throw([&] { SlidingWindowLog(0, 10.0, clock); });
    expect_throw([&] { SlidingWindowLog(2, 0.0, clock); });

    // --- Per-client limits: one bucket each, fully independent ---
    t = 100.0;
    ClientRateLimiter limiter(
        [&] { return std::make_unique<TokenBucket>(1, 0.1, clock); });
    assert(limiter.allow("alice") == true);   // alice's bucket
    assert(limiter.allow("bob") == true);     // separate bucket for bob
    assert(limiter.allow("alice") == false);  // alice is out, bob untouched
    assert(limiter.allow("bob") == false);
    assert(limiter.retry_after("alice") > 0.0);

    // --- LRU bounds memory: only the last max_clients limiters survive ---
    ClientRateLimiter small(
        [&] { return std::make_unique<TokenBucket>(1, 0.1, clock); }, 2);
    small.allow("a");                         // a
    small.allow("b");                         // b
    small.allow("a");                         // a is now most recent
    small.allow("c");                         // evicts b (least recent)
    assert(small.size() == 2);
    assert(small.allow("b") == true);         // b evicted -> fresh bucket admits
    // b's re-admission evicts a -> a also gets a fresh bucket
    assert(small.allow("a") == true);

    // The real threat: a flood of unique IDs must not grow the map past the cap.
    ClientRateLimiter flood(
        [&] { return std::make_unique<TokenBucket>(1, 0.1, clock); }, 2);
    for (int i = 0; i < 1000; ++i) flood.allow("c" + std::to_string(i));
    assert(flood.size() == 2);                // bounded, despite 1000 clients

    // --- Concurrency: 16 threads race one capacity-4 bucket; never over-admit.
    // Fake clock is frozen, so refill can't rescue extra admits: exactly 4 pass.
    t = 200.0;
    ClientRateLimiter shared(
        [&] { return std::make_unique<TokenBucket>(4, 1.0, clock); }, 100);
    int admits = 0;
    std::mutex count_mutex;
    auto worker = [&] {
        if (shared.allow("alice")) {
            std::lock_guard<std::mutex> lock(count_mutex);
            ++admits;
        }
    };
    std::vector<std::thread> threads;
    for (int i = 0; i < 16; ++i) threads.emplace_back(worker);
    for (auto& thread : threads) thread.join();
    assert(admits == 4);                      // no over-admission under races

    // --- Concurrency on the client map: unique IDs from many threads stay bounded
    ClientRateLimiter map_race(
        [&] { return std::make_unique<TokenBucket>(1, 0.1, clock); }, 4);
    std::vector<std::thread> map_threads;
    for (int i = 0; i < 8; ++i) {
        map_threads.emplace_back([&, i] {
            for (int j = 0; j < 8; ++j)
                map_race.allow("g" + std::to_string(i) + "-" + std::to_string(j));
        });
    }
    for (auto& thread : map_threads) thread.join();
    assert(map_race.size() <= 4);             // cap holds under concurrent insert

    std::cout << "Rate limiter self-test passed" << std::endl;
    return 0;
}
