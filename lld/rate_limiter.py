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
