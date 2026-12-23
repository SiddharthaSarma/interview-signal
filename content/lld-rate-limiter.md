# LLD Problem: Rate Limiter

> **Part of [LLD Machine Coding Problems](lld-problems.md)** — the other worked problems, the answer skeleton, and interview Q&A live there.

**Prompt**: *"Build a rate limiter: each client may call the API N times per window. Support bursting, and tell me how you'd deploy it across servers."*

## Clarifying Questions

Before touching classes, pin down the spec. This back-and-forth takes one to three minutes and decides whether you are building the right system or the one you assumed. Cover four areas: **core actions, error handling, boundaries, future extensions.**

> **You:** "What identifies a client — API key, user ID, or IP?"
>
> **Interviewer:** "An opaque client ID string. Don't worry about where it comes from."
>
> *Takeaway: The limiter keys on a string, and identity resolution is someone else's problem. That keeps `allow(client_id)` as the whole interface.*

> **You:** "Is the limit a hard contract — 'never more than N in any 60 seconds' — or a smoothing mechanism where short bursts are fine as long as the average holds?"
>
> **Interviewer:** "Both, actually. Give me a bursty one and an exact one."
>
> *Takeaway: This is the pivotal question, and the one most candidates skip. It decides the data structure: **token bucket** for smoothing, **sliding window log** for the hard contract. Asking it turns "implement a rate limiter" into "implement two, behind one interface."*

> **You:** "When a request is rejected, does the caller need to know when to retry?"
>
> **Interviewer:** "Yes — I'd want to send a `Retry-After` header."
>
> *Takeaway: `allow() -> bool` is not enough; the interface also needs `retry_after()`. Finding that out now is cheap; bolting it on after the class is written is not.*

> **You:** "Is this single-process and in memory?"
>
> **Interviewer:** "Start there. Then tell me how you'd run it across 500 servers."
>
> *Takeaway: In-memory now, distributed as the follow-up. The interface must stay the same so distribution is a swap, not a rewrite — that is what makes the Strategy worth having.*

> **You:** "Can I assume the clock only moves forward?"
>
> **Interviewer:** "No — assume NTP can step it backward. Handle it."
>
> *Takeaway: A backward jump makes `elapsed` negative, and a naive refill mints tokens out of nothing. The fix is to clamp the elapsed time and still re-anchor the last timestamp.*

> **You:** "What happens with a million unique client IDs that each hit once?"
>
> **Interviewer:** "Don't let it eat all the memory."
>
> *Takeaway: The client map must be **bounded**. That constraint separates a demo from a design; name it before coding.*

> **You:** "Do all clients share the same limit, and what should happen if someone configures a zero capacity, zero refill rate, zero request count, or zero window?"
>
> **Interviewer:** "Same limit for now — different limits per tier are a follow-up. Reject zero capacity, zero refill rate, zero request count, and zero window at construction; don't let them fail later under traffic."
>
> *Takeaway: Construction validates the numbers that would otherwise turn `allow()` into a constant `True` or `False`, and the factory is the seam where per-tier limits will plug in.*

## Final Requirements

| In scope | Out of scope (say so out loud) |
|---|---|
| `allow(client_id) -> bool` interface | HTTP middleware wiring, request parsing, the `429` response body |
| `TokenBucket` (bursty) and `SlidingWindowLog` (exact), both behind `Algorithm` | Persistence across restarts |
| `retry_after()` for `429` + `Retry-After` | Distributed setup — *discussed, not coded* |
| Independent limit per client, created through the factory | Different limits per API tier (trivial extension) |
| Injectable `clock`, so tests advance time instead of sleeping | |
| Thread-safe `allow()` and `retry_after()` under concurrent requests | |
| Bounded client map: LRU cap at `max_clients` | |
| Backward clock jumps clamped; zero capacity, zero refill rate, zero request count, or zero window rejected at construction | |

**Edge cases to name up front:**

- A request arrives exactly at the window boundary — an entry exactly one window old must already be out.
- A burst after a long idle — refill is capped at capacity, so idle time cannot hoard tokens.
- The clock jumps backward (NTP) — clamp the refill and re-anchor the timestamp.
- Invalid config (zero capacity, zero refill rate, zero `max_requests`, zero `window_seconds`) — reject at construction.
- Millions of unique client IDs hit once each — the client map is LRU-bounded, and eviction resets that client's limit.
- Two concurrent requests race for the last token — check-and-consume must be one critical section.

## Core Entities and Relationships

Scan the requirements for nouns with behavior or state:

- **Client** — just an ID string. No behavior of its own. **Stays a string**, the same way `Floor` stayed an integer in the elevator problem — promote a noun to a class only when it owns state.
- **Algorithm / Rule** — the thing that decides yes or no. Two concrete variants, so it is an **interface with two implementations** (Strategy). **Clear entity.**
- **TokenBucket** — holds a token count and a refill timestamp. **Clear entity.**
- **SlidingWindowLog** — holds a deque of timestamps. **Clear entity.**
- **ClientRateLimiter** — owns the client-to-algorithm map and enforces the memory cap. **Clear entity.**

| Entity | Responsibility |
|---|---|
| **Algorithm** | Interface: `allow() -> bool`, `retry_after() -> float`. One instance governs **one** client. |
| **TokenBucket** | Smoothing: refill continuously at `refill_rate`/sec, spend one token per request, cap at `capacity`. O(1) state. |
| **SlidingWindowLog** | Exact: keep every timestamp inside the window; admit if fewer than `max_requests`. O(max_requests) memory. |
| **ClientRateLimiter** | Facade: fetch-or-create the right limiter per client, keep the map bounded, stay thread-safe. |

One small language difference worth knowing: Python's ABC gives `retry_after()` a `0.0` default, while the C++ interface declares it pure virtual. Both concrete algorithms override it in both languages.

**Why is one `Algorithm` instance per client, rather than one instance holding a map of all clients?** Because the state each algorithm keeps — a token count, a timestamp deque — is inherently per-client. Making `TokenBucket` multi-client means every method takes a `client_id` and every structure becomes nested. One instance per client keeps each algorithm to two scalars (or one deque) and no knowledge of identity; the facade owns identity and lifetime. It also means adding a third algorithm touches exactly one new class.

## Class Design

Nouns: *client, algorithm, bucket, window, limiter*. Verbs: *allow, refill, prune, evict*. Three decisions to narrate:

1. **The algorithm is a Strategy.** `allow()`/`retry_after()` is the seam, so "now use fixed-window counters" or "now do it in Redis" is a new class, not an edit to the facade. The pattern is covered in [OOP & Design Patterns](oop-design-patterns.md); here the seam buys the distributed swap.
2. **Thread safety belongs to one critical section per decision.** Every read-modify-write — refill-then-spend, prune-then-count, fetch-or-create-then-evict — happens inside one lock. Refill-then-spend is a single critical section in particular: split it and two threads can both see `tokens >= 1` and both spend the same token. In the facade, fetch-or-create, eviction, and the delegated `allow()` share the facade's lock.
3. **The client map is LRU-bounded.** A plain map grows forever under a flood of unique IDs; the cap turns a memory leak into a policy (evicted clients rebuild their bucket).

### Bad Solution: Fixed Window Counter

The tempting shortcut — count requests in a bucket per fixed minute, reset at the top of the minute:

```python
def allow(self):
    now = self._clock()
    minute = int(now) // 60
    if minute != self._minute:          # reset at the boundary
        self._minute, self._count = minute, 0
    if self._count < self.max_requests:
        self._count += 1
        return True
    return False
```

Simple and O(1), but it has a well-known hole: a client can send `max_requests` at 12:00:59 and another `max_requests` at 12:01:00 — **2× the limit inside one second**, while both windows look legal. Fixed windows only bound the rate *within* a window, never across the seam. Say this out loud; it is the standard push-back and interviewers fish for it.

### Great Solution: Two Algorithms Behind One Interface

**Sliding window log** closes that hole: store each request timestamp, drop entries that are at least one window old, and admit if fewer than `max_requests` remain. It is exact by construction — there is no seam, because the window end is anchored to *this* request, not to a clock boundary. The cost is O(max_requests) memory per client.

**Token bucket** is the other answer, for when the limit is a smoothing target rather than a contract: a bucket of `capacity` tokens refills at `refill_rate`/sec and each request spends one. Bursts up to `capacity` are allowed; the long-run rate is capped at `refill_rate`. It uses O(1) state regardless of limit size.

The two are not competing implementations of the same thing — they encode different **promises**, which is why the clarifying question about "hard contract or smoothing?" comes first.

### Bad Solution: An Unbounded Client Map

```python
def allow(self, client_id):
    if client_id not in self._limiters:          # a million unique IDs
        self._limiters[client_id] = self._factory()   # -> a million buckets
    return self._limiters[client_id].allow()
```

Correct under normal traffic; a memory-exhaustion bug under attack. An attacker who rotates client IDs inflates the map until the process dies — and a rate limiter is precisely the component that faces hostile traffic. This is the requirement to name before coding, not after.

### Great Solution: LRU-Capped Map

Cap the map at `max_clients`; on overflow, evict the least-recently-active client. The trade-off, stated out loud: **eviction resets that client's limit**, so a capped map trades strictness for memory. Under a flood, the cap means an attacker cannot grow memory, but honest clients can be evicted by the flood and briefly exceed their limit. That is the right trade for a process-local limiter; if you need strictness, move state to Redis with TTL keys. The C++ self-test makes the reset visible: after `c` evicts `b` from a cap-2 map, `allow("b")` is admitted by a fresh bucket.

**The bug worth guarding against** (it bit the C++ version of this code): Python's `OrderedDict` fuses the map and recency order into one structure, so `popitem(last=False)` is the whole eviction. The C++ twin has to maintain *three* structures — a recency list (`lru_`), an index from client ID to its list position (`index_`), and the owning map from client ID to limiter (`limiters_`) — and eviction must erase the oldest client from **all three**.

Each missed structure has its own failure: leave the entry in `limiters_` and the limiter object stays alive even though the LRU no longer tracks it, so the owning map outgrows `max_clients` while the recency list still looks capped. Drop it from `limiters_` and `index_` but forget the list, and the list accumulates stale IDs; the next eviction then pops an ID whose limiter is already gone, so the map can grow past the cap anyway. Leave `index_` holding an iterator to a removed list node and the next lookup passes a dangling iterator to `lru_.splice` — undefined behavior. `size()` reads `limiters_.size()`, so checking only `size()` cannot prove the three agree; keep `lru_.size() == index_.size() == limiters_.size()`.

The self-test drives 1000 unique clients through a cap-2 limiter and asserts the owning map is still size 2; that assertion is what turns "bounded" from a claim into a check.

```mermaid
classDiagram
    class Algorithm {
        <<abstract>>
        +allow()* bool
        +retry_after()* float
    }
    class TokenBucket {
        -capacity: int
        -refill_rate: float
        -_tokens: float
        -_last_ts: float
        +allow() bool
        +retry_after() float
        -_advance(now) void
    }
    class SlidingWindowLog {
        -max_requests: int
        -window_seconds: float
        -_log: Deque
        +allow() bool
        +retry_after() float
        -_prune(now) void
    }
    class ClientRateLimiter {
        -_factory: Callable
        -_limiters: LRU Dict
        -_max_clients: int
        +allow(client_id) bool
        +retry_after(client_id) float
        -_get(client_id) Algorithm
    }
    Algorithm <|-- TokenBucket : implements
    Algorithm <|-- SlidingWindowLog : implements
    ClientRateLimiter "1" o-- "1..*" Algorithm : one per client, LRU-bounded
```

## Implementation

The complete files live at `lld/rate_limiter.py` and `lld/rate_limiter.cpp`; both are embedded byte-for-byte in [Appendix: Full Runnable Source](#appendix-full-runnable-source), including their self-tests. This section pulls out the three mechanisms that carry the design: atomic refill-and-spend in the token bucket, the exact boundary and `retry_after()` in the sliding window, and the LRU-bounded facade. Each excerpt pairs Python first with the C++ twin; the `Algorithm` interface and the class declarations are in the appendix.

### Atomic refill and spend

`TokenBucket.allow()` does three things in one critical section: refill for elapsed time, check for a token, and spend it. `retry_after()` repeats the refill and returns the wait until one token exists. The lock covers the whole read-modify-write, and both languages read the injected clock inside the lock.

The backward-clock guard lives in `_advance()` / `advance()`: `elapsed = max(0, now - last_ts)` stops an NTP step from minting tokens, while re-anchoring `last_ts` keeps the next refill measured from the right instant. The refill is also capped at `capacity` on every advance, which is why idle time cannot hoard tokens.

**Python**

```python
    def allow(self) -> bool:
        with self._lock:                       # protect tokens/last_ts
            self._advance(self._clock())
            if self._tokens >= 1:
                self._tokens -= 1
                return True
            return False

    def retry_after(self) -> float:
        with self._lock:
            self._advance(self._clock())
            if self._tokens >= 1:
                return 0.0
            return (1.0 - self._tokens) / self.refill_rate

    def _advance(self, now: float) -> None:
        # A backward clock jump must not mint tokens: clamp, but re-anchor.
        elapsed = max(0.0, now - self._last_ts)
        self._tokens = min(self.capacity, self._tokens + elapsed * self.refill_rate)
        self._last_ts = now
```

**C++**

```cpp
    bool allow() override {
        std::lock_guard<std::mutex> lock(mutex_);   // protect tokens/last_ts
        advance(clock_());
        if (tokens_ >= 1.0) {
            tokens_ -= 1.0;
            return true;
        }
        return false;
    }

    double retry_after() override {
        std::lock_guard<std::mutex> lock(mutex_);
        advance(clock_());
        if (tokens_ >= 1.0) return 0.0;
        return (1.0 - tokens_) / refill_rate_;
    }

private:
    void advance(double now) {
        // A backward clock jump must not mint tokens: clamp, but re-anchor.
        double elapsed = std::max(0.0, now - last_ts_);
        tokens_ = std::min(static_cast<double>(capacity_), tokens_ + elapsed * refill_rate_);
        last_ts_ = now;
    }
```

### Exact window boundary and Retry-After

`SlidingWindowLog` keeps one timestamp per admitted request. `allow()` prunes entries at or beyond the window edge, checks the count against `max_requests`, and appends the current timestamp. `retry_after()` returns the time until the oldest entry slides out, so it is derived from the front of the deque rather than from a fixed clock boundary.

The prune test is `<= cutoff`, not `<`: an entry exactly one window old is already out. That is what makes "2 per 10 seconds" admit a third request at exactly `t + 10` rather than at `t + 10.000...1`. Both versions hold the lock across prune, check, and append. C++ captures `now` once; Python calls the injected clock once for prune and again for the append, and the lock is what keeps the second read from interleaving with another request.

**Python**

```python
    def allow(self) -> bool:
        with self._lock:                       # protect the log deque
            self._prune(self._clock())
            if len(self._log) < self.max_requests:
                self._log.append(self._clock())
                return True
            return False

    def retry_after(self) -> float:
        with self._lock:
            now = self._clock()
            self._prune(now)
            if len(self._log) < self.max_requests:
                return 0.0
            return max(0.0, self._log[0] + self.window_seconds - now)

    def _prune(self, now: float) -> None:
        # Caller holds the lock. `<=` so an entry exactly one window old is out.
        cutoff = now - self.window_seconds
        while self._log and self._log[0] <= cutoff:
            self._log.popleft()
```

**C++**

```cpp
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
        // `<= cutoff`, not `<`: an entry exactly one window old is already out.
        while (!log_.empty() && log_.front() <= cutoff) log_.pop_front();
    }
```

### Bounded LRU facade

`ClientRateLimiter` is the facade: one lock, one bounded map, one factory. `allow()` and `retry_after()` take the facade lock, fetch or create the client's limiter, and delegate to it while still holding the lock. `_get()` / `get()` creates a fresh limiter for a new client — evicting the least-recent client first if the map is at `max_clients` — and marks an existing client as most recently used (Python `move_to_end`; C++ `lru_.splice`).

Eviction is the bounded-memory guarantee. Python's `popitem(last=False)` drops the oldest entry from the `OrderedDict`; C++ erases the oldest ID from `limiters_`, `index_`, and `lru_`. Both wrap the whole decision — fetch-or-create, eviction, and the delegated `allow()` — in one critical section, which is the trade-off discussed under [Correctness and Concurrency](#correctness-and-concurrency). The C++ facade also exposes `size()` under the same lock for tests and metrics; Python's self-test reads `_limiters` directly.

**Python**

```python
    def allow(self, client_id: str) -> bool:
        with self._lock:
            return self._get(client_id).allow()

    def retry_after(self, client_id: str) -> float:
        with self._lock:
            return self._get(client_id).retry_after()

    def _get(self, client_id: str) -> Algorithm:
        limiter = self._limiters.get(client_id)
        if limiter is None:
            if len(self._limiters) >= self._max_clients:
                self._limiters.popitem(last=False)
            limiter = self._factory()
            self._limiters[client_id] = limiter
        else:
            self._limiters.move_to_end(client_id)
        return limiter
```

**C++**

```cpp
    bool allow(const std::string& client_id) {
        std::lock_guard<std::mutex> lock(mutex_);
        return get(client_id)->allow();
    }

    double retry_after(const std::string& client_id) {
        std::lock_guard<std::mutex> lock(mutex_);
        return get(client_id)->retry_after();
    }

private:
    Algorithm* get(const std::string& client_id) {
        auto it = index_.find(client_id);
        if (it == index_.end()) {
            if (limiters_.size() >= max_clients_) {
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
        lru_.splice(lru_.begin(), lru_, it->second);
        return limiters_[client_id].get();
    }
```

## Walkthrough

Walk through a concrete scenario out loud; it catches logic bugs before the interviewer does.

### Token bucket: capacity 3, refill 1 token/sec, clock starts at t = 100

| Time | Action | Tokens after refill | Result | Tokens after |
|---|---|---|---|---|
| 100 | `allow()` | 3.0 | **allow** (burst) | 2.0 |
| 100 | `allow()` | 2.0 | **allow** | 1.0 |
| 100 | `allow()` | 1.0 | **allow** | 0.0 |
| 100 | `allow()` | 0.0 | **deny** — bucket empty | 0.0 |
| 102 | `allow()` | 0.0 + 2 × 1 = 2.0 | **allow** (2s refilled 2) | 1.0 |
| 102 | `allow()` | 1.0 | **allow** | 0.0 |
| 102 | `allow()` | 0.0 | **deny** — drained again | 0.0 |

Three properties this table makes visible:

- **Burst is bounded by capacity, not by time.** All three initial requests pass in the same instant; that is the feature, and it is why the bucket is the right answer for "clients retry in clumps."
- **Refill is capped at capacity.** The self-test drains a capacity-2 bucket, advances 100 seconds at 10 tokens/sec, and still denies the third request; without the `min(capacity, ...)`, that idle time would have minted 1000 tokens. One idle client could otherwise burst for a minute.
- **Refill and spend share one critical section.** `TokenBucket.allow()` reads the clock once, refills, checks, and spends under the same lock. Split the steps and two threads can both see `tokens >= 1` and both spend the same token.

### Sliding window: 2 requests per 10 seconds

| Time | Action | Log after | Result |
|---|---|---|---|
| 100 | `allow()` | [100] | **allow** |
| 101 | `allow()` | [100, 101] | **allow** |
| 101 | `allow()` | [100, 101] | **deny** — 2 in flight |
| 110 | `allow()` | [101, 110] | **allow** — the t=100 entry is exactly 10s old, so it slides out |

At t=110 the oldest entry is exactly one window old and is dropped. The prune test is `<= cutoff`, not `<`; that single character is the difference between "2 per 10 seconds" and "2 per 10.000...1 seconds", and it is the kind of off-by-one an interviewer will ask you to justify. The self-test's second window case pins the same span from 100 to 110 with requests at 105 and 109.9: both stay inside at 109.9, and at 110 the t=100 entry is exactly 10 seconds old and drops out.

## Correctness and Concurrency

### Edge-case checklist

Walk this list out loud while implementing:

1. **Refill before you check, not after.** Spending against a stale token count either over- or under-admits depending on how stale it is.
2. **Refill and spend in one critical section.** Two threads that both read `tokens >= 1` and both decrement double-spend the same token; the lock must cover the read-modify-write, not just the writes. In the facade, fetch-or-create, eviction, and the delegated `allow()` also share one lock.
3. **Cap the refill at capacity.** Otherwise idle time becomes a hoarded burst.
4. **Clamp a backward clock and re-anchor.** Use `elapsed = max(0, now - last_ts)`. A negative `elapsed` silently mints tokens on an NTP correction; clamping costs one line. Still re-anchor `last_ts` (`_last_ts` in Python) even when clamped, or the next refill is measured from a stale point. The default clocks are wall-clock (`time.time` and `system_clock::now()`); a monotonic clock is the cleaner fix when you control it, and the clamp is the guard when you do not.
5. **The window prune is `<=`, not `<`.** An entry exactly one window old has already expired.
6. **Validate config at construction.** Zero capacity or zero refill rate, or zero `max_requests` or zero `window_seconds`, produces a limiter that never admits or always admits. Both constructors raise (`ValueError` in Python, `std::invalid_argument` in C++) rather than defer the failure to traffic.
7. **Evict from every structure.** In the C++ LRU that means the recency list, the index, and the owning map. Python's `OrderedDict` fuses map and recency order, so `popitem(last=False)` is the whole eviction.

### Concurrency

The invariant is *check-and-consume is atomic*: one request's refill or prune, its check, and its spend or append must happen without another request interleaving.

In `TokenBucket.allow()`, the lock covers the refill (`_advance()` / `advance()`), the `tokens >= 1` test, and the decrement. Suppose refill, check, and decrement each took the lock separately: thread A refills one token and sees `tokens >= 1`; thread B refills zero more, sees the same token, and spends it; thread A then takes the lock for its decrement and spends it again. Two admits for one token. Keeping the whole decision under one lock makes "no over-admission" a property of the code rather than of the test. `SlidingWindowLog` needs the same treatment for prune, count, and append, and `retry_after()` takes the same lock so it sees a consistent state.

Granularity is per algorithm, plus one facade lock. Each limiter owns its own mutex, so two standalone buckets do not contend. The facade holds its single mutex across fetch-or-create, eviction, and the delegated `allow()`/`retry_after()`, so requests for different clients do serialize at the facade in this implementation. That is a deliberate trade: one lock makes the map and LRU invariants simple to prove, and it is the first thing to shard if map contention dominates. Lock order is always facade lock, then algorithm lock, and an algorithm never calls back into the facade, so there is no cycle to deadlock.

The self-test freezes the clock and fires 16 threads at a capacity-4 bucket through the facade: with no time passing, refill cannot rescue extra admits, so the result must be **exactly** 4, not at most 4. That distinction matters — a test that only asserts `<= 4` would pass on a broken implementation that admits nothing at all. A second concurrency case pushes 64 unique client IDs from 8 threads through a cap-4 limiter and asserts the map is still at most 4. That is the map's eviction under concurrent fetch-or-create; the deterministic flood test in Class Design does the same with 1000 unique IDs at cap 2. Both the map race and the flood test check the owning map (`size()` in C++, `_limiters` in Python); an even stricter C++ test would assert `lru_.size() == index_.size() == limiters_.size()` after the race.

## Extensibility

These are the common follow-ups; explain how the classes adapt, not necessarily code them.

1. **"Add fixed-window counters, a leaky bucket, or a sliding-window counter."** A new `Algorithm` subclass; the facade and the other algorithms stay untouched. That is the payoff of the Strategy seam. If you add fixed-window, say out loud that it reintroduces the 2× boundary burst described above — it is a memory win bought with exactness. A sliding-window counter (bucketed timestamps with weighted counts) sits between the two: approximate like fixed window, far less memory than one timestamp per request.
2. **"Different limits per API tier (free vs. pro)."** The factory already builds one limiter per client from no arguments, so key the map on `(client_id, tier)` and have the factory read that tier's config. `Algorithm` does not change. The alternative — a limit field on the algorithm plus a lookup — is the design you get if you forgot the factory.
3. **"Serve `Retry-After` on the `429` response."** Already on the interface as `retry_after()`: the bucket returns `(1 - tokens) / refill_rate`, the window returns the time until the oldest entry expires. Map it to HTTP `429` + `Retry-After`. The two are computed differently because the two algorithms have different notions of when the client may go again.
4. **"Deploy across 500 servers."** This is the headline follow-up, and the interface is why it is a swap rather than a rewrite: implement `Algorithm` over Redis and keep `allow()`/`retry_after()` identical. The whole check-and-consume becomes a **Lua script** so it is atomic on the server — the same check-and-consume invariant, enforced by Redis's single-threaded script execution instead of a mutex. Use per-client keys with TTL so state expires on its own. The alternative is sticky routing by client hash: no shared state, but limits drift on rebalance and a server dying resets its clients. Discuss **cold start** (empty Redis means everyone is allowed until state builds) and **fail-open vs. fail-closed** (if Redis is down, do you admit or reject? Admitting is kinder to users, rejecting is kinder to the service — pick and justify). The full system-design treatment is in [Distributed Rate Limiter](hld-design-rate-limiter.md).
5. **"Persist across restarts."** Same answer as above: durable state lives in the store, not the process. A restart loses in-memory state, so limits reset — acceptable for smoothing, not acceptable for billing-grade quotas.
6. **"Eviction resets a client's limit — fix that."** If per-client history must survive eviction, the state cannot live in the process at all. Move it to Redis with TTL keys; the LRU cap then only bounds a local cache, not the source of truth.
7. **"Observability."** Emit admits and denials per client plus a gauge for map size. In a real deployment the map size is the metric that tells you a flood is happening — and it is the metric that would have flagged the eviction bug above. The C++ facade already exposes `size()` under the lock; add the same accessor to Python, where the self-test currently reads `_limiters` directly.

## What's Expected at Each Level

What the interviewer is listening for at each level:

- **Junior** — model `TokenBucket` (or a simple counter), implement `allow()` returning a bool, handle the "no tokens left" case, and inject the clock so tests do not sleep. A single global limiter with no per-client story is acceptable; a working demo that drains a bucket and refills is the bar.
- **Mid-level** — both algorithms behind one interface, with the trade-off stated (bucket O(1) state and permits bursts; window log is exact but O(max_requests) memory); per-client isolation; thread-safe check-and-consume under a lock; `retry_after()` for `429`; refill capped at capacity; the boundary handled as `<=`; concurrency covered by a test.
- **Senior** — ask "hard contract or smoothing?" up front and let it select the data structure; name the fixed-window 2× boundary burst unprompted; treat **bounded memory** as a requirement, not an afterthought (LRU cap, and eviction from *all* structures); handle the backward clock and say why; keep the interface distributed-ready so the 500-server follow-up is a swap, and discuss cold start and fail-open/fail-closed; note that eviction trades strictness for memory and that strictness requires moving state out of the process.

## Follow-up Questions and Pushback

Expect these challenges in the last ten minutes. Answer with the concrete mechanism and the trade-off, not a slogan.

| Push-back | Answer |
|---|---|
| "Is it thread-safe?" | Yes — every mutation is under a lock, and refill-then-spend is a *single* critical section so two threads cannot double-spend one token. The facade's lock also covers fetch-or-create and eviction. The test freezes the clock, fires 16 threads at a capacity-4 bucket, and asserts **exactly** 4 admits. |
| "Why not `<= 4` in that test?" | A test that only bounds over-admission would also pass on a limiter that admits nothing. Freezing the clock removes refill as a variable, so the expected value is exact — that is what makes the test meaningful. |
| "This is single-process. 500 servers?" | Central store = Redis, with the whole `allow()` as a **Lua script** so check-and-consume is atomic; per-client keys with TTL. Alternative: sticky routing per client (no shared state, limits drift on rebalance). Also discuss cold start and fail-open vs. fail-closed. |
| "Clock jumps backward." | `elapsed = max(0, now - last_ts)`: a negative elapsed would mint tokens, so clamp it, but still re-anchor `last_ts`. Monotonic clocks are the cleaner fix; NTP steps are why the guard is worth one line. |
| "Bucket vs window — which ships?" | Bucket when you want to permit bursts (clients retry in clumps); window log when the limit is a hard contract (billing, quotas). Cost: bucket is O(1) state, log is O(max_requests) memory. |
| "Why not fixed-window counters?" | O(1) memory, but a client can send the full quota at 12:00:59 and again at 12:01:00 — **2× the limit in one second** while both windows look legal. Fine for coarse dashboards, wrong for a contract. |
| "Return when the client may retry." | `retry_after()` is on the interface: the bucket returns `(1 - tokens) / refill_rate`, the window returns the time until the oldest entry expires. Map to HTTP `429` + `Retry-After`. |
| "Memory per client is unbounded (million clients)." | The client map is an **LRU capped at `max_clients`**; the self-test drives 1000 unique IDs through a cap-2 limiter and asserts only two limiters remain. Eviction must erase from the recency list, the index, *and* the owning map — missing the owning map is a leak. |
| "LRU eviction resets a client's limit." | True — a capped map trades strictness for memory. Under a flood, honest clients can be evicted. If limits must survive eviction, move state to Redis with TTL keys; the LRU then bounds a local cache, not the source of truth. |
| "Different limits per tier?" | The factory builds one limiter per client, so key on `(client_id, tier)` and let the factory read tier config. No change to `Algorithm`. |
| "Refill after a long idle gives a huge burst." | No — refill is `min(capacity, tokens + elapsed * rate)`, so the bucket tops out at capacity. Without that clamp, one idle client could burst for a minute. |
| "What breaks on restart?" | In-memory state is lost, so limits reset. Acceptable for smoothing; for billing-grade quotas the state has to live in the store (same Redis answer). |

## Appendix: Full Runnable Source

The two runnable files are `lld/rate_limiter.py` and `lld/rate_limiter.cpp`. Run the Python self-test with `python3 lld/rate_limiter.py`; build and run the C++ twin with `g++ -std=c++17 -pthread lld/rate_limiter.cpp -o /tmp/rate_limiter && /tmp/rate_limiter`. Both print `Rate limiter self-test passed`. The listings below are the exact files, including header comments and self-tests.

**Python**

```python
"""Rate Limiter - token bucket + sliding window (LLD machine coding).

Both algorithms share one interface, allow() -> bool, take an injectable
clock, and are thread-safe (a lock guards every mutation). ClientRateLimiter
keeps ONE limiter per client in a bounded LRU cache so a flood of unique
client IDs cannot leak memory, and is itself thread-safe.
"""
from __future__ import annotations

import threading
import time
from abc import ABC, abstractmethod
from collections import deque
from collections.abc import Callable
from typing import OrderedDict


class Algorithm(ABC):
    """One limiter instance governs ONE client."""

    @abstractmethod
    def allow(self) -> bool: ...

    def retry_after(self) -> float:
        """Seconds until the next request could be allowed. 0.0 if allowed now."""
        return 0.0


class TokenBucket(Algorithm):
    """Bucket holds up to `capacity` tokens, refilled at `refill_rate`/sec."""

    def __init__(self, capacity: int, refill_rate: float,
                 clock: Callable[[], float] = time.time) -> None:
        if capacity <= 0 or refill_rate <= 0:
            raise ValueError("capacity and refill_rate must be positive")
        self.capacity = capacity
        self.refill_rate = refill_rate
        self._clock = clock
        self._tokens = float(capacity)
        self._last_ts = clock()
        self._lock = threading.Lock()

    def allow(self) -> bool:
        with self._lock:                       # protect tokens/last_ts
            self._advance(self._clock())
            if self._tokens >= 1:
                self._tokens -= 1
                return True
            return False

    def retry_after(self) -> float:
        """How long until one token has refilled."""
        with self._lock:
            self._advance(self._clock())
            if self._tokens >= 1:
                return 0.0
            return (1.0 - self._tokens) / self.refill_rate

    def _advance(self, now: float) -> None:
        """Refill for elapsed time. Caller holds the lock."""
        # A clock that jumps backward (NTP correction) must not mint tokens:
        # clamp the refill, but still re-anchor so the next advance is honest.
        elapsed = max(0.0, now - self._last_ts)
        self._tokens = min(self.capacity, self._tokens + elapsed * self.refill_rate)
        self._last_ts = now


class SlidingWindowLog(Algorithm):
    """Exact: at most `max_requests` inside any `window_seconds` span."""

    def __init__(self, max_requests: int, window_seconds: float,
                 clock: Callable[[], float] = time.time) -> None:
        if max_requests <= 0 or window_seconds <= 0:
            raise ValueError("max_requests and window_seconds must be positive")
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self._clock = clock
        self._log: deque[float] = deque()
        self._lock = threading.Lock()

    def allow(self) -> bool:
        with self._lock:                       # protect the log deque
            self._prune(self._clock())
            if len(self._log) < self.max_requests:
                self._log.append(self._clock())
                return True
            return False

    def retry_after(self) -> float:
        """How long until the oldest entry slides out of the window."""
        with self._lock:
            now = self._clock()
            self._prune(now)
            if len(self._log) < self.max_requests:
                return 0.0
            return max(0.0, self._log[0] + self.window_seconds - now)

    def _prune(self, now: float) -> None:
        """Drop entries that have slid out of the window. Caller holds the lock."""
        cutoff = now - self.window_seconds
        # `<= cutoff` (not `<`): an entry exactly one window old is already out,
        # which is what makes "2 per 10s" allow a 3rd request exactly at t+10.
        while self._log and self._log[0] <= cutoff:
            self._log.popleft()


class ClientRateLimiter:
    """Facade: one limiter per client, in a bounded LRU (max_clients).

    A plain dict would grow forever under a flood of unique client IDs; the
    LRU evicts the least-recently-active client once the cap is hit.
    """

    def __init__(self, factory: Callable[[], Algorithm],
                 max_clients: int = 10_000) -> None:
        self._factory = factory
        self._max_clients = max_clients
        self._limiters: OrderedDict[str, Algorithm] = OrderedDict()
        self._lock = threading.Lock()

    def allow(self, client_id: str) -> bool:
        with self._lock:
            return self._get(client_id).allow()

    def retry_after(self, client_id: str) -> float:
        """Seconds until `client_id` may retry (0.0 if it can go now)."""
        with self._lock:
            return self._get(client_id).retry_after()

    def _get(self, client_id: str) -> Algorithm:
        """Fetch-or-create a client's limiter. Caller holds the lock."""
        limiter = self._limiters.get(client_id)
        if limiter is None:
            if len(self._limiters) >= self._max_clients:
                # Evict the least-recently-used client limiter.
                self._limiters.popitem(last=False)
            limiter = self._factory()
            self._limiters[client_id] = limiter
        else:
            self._limiters.move_to_end(client_id)   # mark as recently used
        return limiter


if __name__ == "__main__":
    t = [100.0]
    clock = lambda: t[0]

    # --- Token bucket: bursts up to capacity, then refills over time ---
    bucket = TokenBucket(3, refill_rate=1.0, clock=clock)
    assert [bucket.allow() for _ in range(3)] == [True, True, True]   # burst
    assert bucket.allow() is False                                    # empty
    t[0] += 2.0                       # 2 seconds -> 2 tokens refilled
    assert bucket.allow() is True
    assert bucket.allow() is True
    assert bucket.allow() is False    # drained again

    # --- Refill is capped at capacity (idle bucket can't hoard tokens) ---
    b2 = TokenBucket(2, refill_rate=10.0, clock=clock)
    assert [b2.allow() for _ in range(2)] == [True, True]
    t[0] += 100.0                     # long idle -> would mint 1000 tokens
    assert [b2.allow() for _ in range(3)] == [True, True, False]   # capped at 2

    # --- retry_after: maps straight onto HTTP 429 + Retry-After ---
    b3 = TokenBucket(1, refill_rate=2.0, clock=clock)   # 1 token / 0.5s
    assert b3.allow() is True
    assert b3.retry_after() == 0.5
    t[0] += 0.5
    assert b3.retry_after() == 0.0    # refilled -> may go now
    assert b3.allow() is True

    # --- Backward clock jump must not mint tokens (NTP correction) ---
    b4 = TokenBucket(1, refill_rate=1.0, clock=clock)
    assert b4.allow() is True         # drained
    assert b4.allow() is False
    t[0] -= 500.0                     # clock jumps backward 500s
    assert b4.allow() is False        # clamped: no free tokens

    # --- Sliding window log: exact, and the boundary is inclusive ---
    window = SlidingWindowLog(max_requests=2, window_seconds=10, clock=clock)
    assert window.allow() is True
    t[0] += 1.0
    assert window.allow() is True
    assert window.allow() is False    # window full
    t[0] += 9.0                       # first request is now exactly 10s old
    assert window.allow() is True     # oldest slid out (<= cutoff, not <)
    # retry_after for the window = time until the oldest entry expires
    assert window.retry_after() == 1.0
    t[0] += 1.0
    assert window.retry_after() == 0.0

    # --- Window is a true sliding span, not a fixed bucket ---
    t[0] = 100.0
    w2 = SlidingWindowLog(max_requests=2, window_seconds=10, clock=clock)
    assert w2.allow() is True         # t=100
    t[0] = 105.0
    assert w2.allow() is True         # t=105
    t[0] = 109.9
    assert w2.allow() is False        # both still inside the span
    t[0] = 110.0
    assert w2.allow() is True         # t=100 entry is 10s old -> out

    # --- Invalid configuration is rejected at construction ---
    for bad in [lambda: TokenBucket(0, 1.0, clock=clock),
                lambda: TokenBucket(3, 0.0, clock=clock),
                lambda: SlidingWindowLog(0, 10.0, clock=clock),
                lambda: SlidingWindowLog(2, 0.0, clock=clock)]:
        try:
            bad()
            raise AssertionError("expected invalid config to raise")
        except ValueError:
            pass

    # --- Per-client limits: one bucket each, fully independent ---
    t[0] = 100.0
    limiter = ClientRateLimiter(lambda: TokenBucket(1, 0.1, clock=clock))
    assert limiter.allow("alice") is True    # alice's bucket
    assert limiter.allow("bob") is True      # separate bucket for bob
    assert limiter.allow("alice") is False   # alice is out, bob untouched
    assert limiter.allow("bob") is False
    assert limiter.retry_after("alice") > 0.0

    # --- LRU bounds memory: only the last max_clients limiters survive ---
    small = ClientRateLimiter(lambda: TokenBucket(1, 0.1, clock=clock), max_clients=2)
    small.allow("a")                         # a
    small.allow("b")                         # b
    small.allow("a")                         # a is now most recent
    small.allow("c")                         # evicts b
    assert set(small._limiters.keys()) == {"a", "c"}

    # The real threat: a flood of unique IDs must not grow the map past the cap.
    flood = ClientRateLimiter(lambda: TokenBucket(1, 0.1, clock=clock), max_clients=2)
    for i in range(1000):
        flood.allow(f"c{i}")
    assert len(flood._limiters) == 2          # bounded, despite 1000 clients

    # --- Concurrency: 16 threads race one capacity-4 bucket; never over-admit.
    # Fake clock is frozen, so refill can't rescue extra admits: exactly 4 pass.
    import concurrent.futures as futures

    t[0] = 200.0
    shared = ClientRateLimiter(
        lambda: TokenBucket(4, refill_rate=1.0, clock=clock), max_clients=100)
    with futures.ThreadPoolExecutor(max_workers=16) as ex:
        results = list(ex.map(lambda _: shared.allow("alice"), range(16)))
    assert sum(results) == 4                 # no over-admission under races

    # --- Concurrency on the client map: unique IDs from many threads stay bounded
    map_race = ClientRateLimiter(lambda: TokenBucket(1, 0.1, clock=clock), max_clients=4)
    with futures.ThreadPoolExecutor(max_workers=8) as ex:
        list(ex.map(lambda i: map_race.allow(f"g{i}"), range(64)))
    assert len(map_race._limiters) <= 4      # cap holds under concurrent insert

    print("Rate limiter self-test passed")
```

**C++**

```cpp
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
```
