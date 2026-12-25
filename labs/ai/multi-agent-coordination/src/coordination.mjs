// Coordination primitives for the multi-agent lab: budget propagation, cancellation
// trees, shared-state fencing/dedupe, and deadline-bounded joins.
//
// These are teaching-grade deterministic implementations, not a production runtime:
// persistence, atomic compare-and-set in a real database, clocks, and transport
// retries are out of scope (see the lab README). All time is a simulated integer
// passed in by the caller; nothing here reads a wall clock or uses real timers.

const DIMENSIONS = ['tokens', 'costUnits', 'wallMs', 'toolCalls'];
const BUDGET_OPTION_KEYS = ['name', 'parent', 'tokens', 'costUnits', 'wallMs', 'toolCalls', 'deadlineMs'];

function assertNonNegativeFinite(value, label) {
  if (typeof value !== 'number' || Number.isNaN(value) || !Number.isFinite(value) || value < 0) {
    throw new TypeError(`${label} must be a finite non-negative number`);
  }
}

function assertLimit(value, label) {
  if (typeof value !== 'number' || Number.isNaN(value) || value < 0 || (value !== Infinity && !Number.isFinite(value))) {
    throw new TypeError(`${label} must be a non-negative number or Infinity`);
  }
}

export class BudgetExceededError extends Error {
  constructor(dimension, requested, available, budgetName) {
    super(`budget "${budgetName}" exceeded: ${dimension} requested ${requested}, available ${available}`);
    this.name = 'BudgetExceededError';
    this.dimension = dimension;
    this.requested = requested;
    this.available = available;
    this.budgetName = budgetName;
  }
}

/**
 * Hierarchical budget node.
 *
 * Semantics:
 * - A node has hard `limit` ceilings for tokens, costUnits, wallMs, and toolCalls,
 *   plus an absolute `deadlineMs` on the caller's simulated clock.
 * - A child allocation is attenuated by its parent: each dimension is clamped to what
 *   the parent can still grant (limit - spent - reserved), and the child's deadline is
 *   never later than the parent's. The parent reserves the child's ceiling so siblings
 *   cannot oversubscribe it.
 * - `spend()` is all-or-nothing: it validates every dimension and the deadline before
 *   mutating anything. A child spends against its own ceiling; its spend is folded into
 *   the parent only when the child closes.
 * - `close()` releases the unused reservation and adds actual spend to the parent. A
 *   node with open children refuses to close, so accounting cannot silently leak.
 */
export class Budget {
  constructor(options = {}) {
    for (const key of Object.keys(options)) {
      if (!BUDGET_OPTION_KEYS.includes(key)) throw new TypeError(`unknown budget option "${key}"`);
    }
    const {
      name = 'root',
      parent = null,
      tokens = Infinity,
      costUnits = Infinity,
      wallMs = Infinity,
      toolCalls = Infinity,
      deadlineMs = Infinity,
    } = options;
    if (typeof name !== 'string' || name.length === 0) throw new TypeError('budget name must be a non-empty string');
    if (parent !== null && !(parent instanceof Budget)) throw new TypeError('budget parent must be a Budget or null');
    assertLimit(tokens, 'tokens');
    assertLimit(costUnits, 'costUnits');
    assertLimit(wallMs, 'wallMs');
    assertLimit(toolCalls, 'toolCalls');
    assertLimit(deadlineMs, 'deadlineMs');

    this.name = name;
    this.parent = parent;
    this.limit = { tokens, costUnits, wallMs, toolCalls };
    this.deadlineMs = deadlineMs;
    this.spent = { tokens: 0, costUnits: 0, wallMs: 0, toolCalls: 0 };
    // Only children of this node are counted here; a leaf's reserved totals are 0.
    this.reserved = { tokens: 0, costUnits: 0, wallMs: 0, toolCalls: 0 };
    this.children = [];
    this.closed = false;
  }

  /** Headroom left for this node's own direct spend (excludes reservations for children). */
  available(dimension = 'tokens') {
    if (!DIMENSIONS.includes(dimension)) throw new TypeError(`unknown budget dimension "${dimension}"`);
    if (this.limit[dimension] === Infinity) return Infinity;
    return Math.max(0, this.limit[dimension] - this.spent[dimension] - this.reserved[dimension]);
  }

  /** Remaining headroom against the limit, ignoring child reservations. */
  remaining(dimension = 'tokens') {
    if (!DIMENSIONS.includes(dimension)) throw new TypeError(`unknown budget dimension "${dimension}"`);
    if (this.limit[dimension] === Infinity) return Infinity;
    return Math.max(0, this.limit[dimension] - this.spent[dimension]);
  }

  /**
   * Charge a set of increments at simulated time `nowMs`.
   * Throws BudgetExceededError without mutating anything if a ceiling or deadline
   * would be crossed. `wallMs` is the duration of this charge; `nowMs + wallMs` must
   * not pass `deadlineMs`.
   */
  spend(increments = {}, { nowMs = 0 } = {}) {
    if (this.closed) throw new Error(`budget "${this.name}" is closed`);
    assertNonNegativeFinite(nowMs, 'nowMs');
    for (const key of Object.keys(increments)) {
      if (!DIMENSIONS.includes(key)) throw new TypeError(`unknown budget dimension "${key}"`);
      assertNonNegativeFinite(increments[key], `spend.${key} (${this.name})`);
    }
    const wall = increments.wallMs ?? 0;
    if (nowMs > this.deadlineMs) {
      throw new BudgetExceededError('deadlineMs', nowMs, this.deadlineMs, this.name);
    }
    if (nowMs + wall > this.deadlineMs) {
      throw new BudgetExceededError('deadlineMs', nowMs + wall, this.deadlineMs, this.name);
    }
    for (const dimension of DIMENSIONS) {
      const amount = increments[dimension] ?? 0;
      if (amount === 0 || this.limit[dimension] === Infinity) continue;
      const available = this.available(dimension);
      if (amount > available) {
        throw new BudgetExceededError(dimension, amount, available, this.name);
      }
    }
    for (const dimension of DIMENSIONS) {
      this.spent[dimension] += increments[dimension] ?? 0;
    }
    return this;
  }

  /**
   * Derive an attenuated child budget.
   * Requested dimensions above the parent's available headroom are clamped; a missing
   * or Infinity request takes all available headroom. The child's deadline is
   * min(parent deadlineMs, requested deadlineMs). `clamped` records which dimensions
   * were reduced relative to the request.
   */
  child(options = {}) {
    if (this.closed) throw new Error(`cannot derive a child from closed budget "${this.name}"`);
    if (options === null || typeof options !== 'object') throw new TypeError('child options must be an object');
    const allowed = ['name', 'tokens', 'costUnits', 'wallMs', 'toolCalls', 'deadlineMs'];
    for (const key of Object.keys(options)) {
      if (!allowed.includes(key)) throw new TypeError(`unknown child budget option "${key}"`);
    }
    const { name = 'child', tokens, costUnits, wallMs, toolCalls, deadlineMs } = options;
    if (typeof name !== 'string' || name.length === 0) throw new TypeError('child budget name must be a non-empty string');
    const requested = {
      tokens: tokens ?? Infinity,
      costUnits: costUnits ?? Infinity,
      wallMs: wallMs ?? Infinity,
      toolCalls: toolCalls ?? Infinity,
    };
    for (const dimension of DIMENSIONS) {
      assertLimit(requested[dimension], `child.${dimension}`);
    }
    assertLimit(deadlineMs ?? Infinity, 'child.deadlineMs');

    const allocated = {};
    const clamped = {};
    for (const dimension of DIMENSIONS) {
      const requestedAmount = requested[dimension];
      const headroom = this.available(dimension);
      let granted;
      if (headroom === Infinity) {
        granted = requestedAmount;
      } else if (requestedAmount === Infinity || requestedAmount > headroom) {
        granted = headroom;
      } else {
        granted = requestedAmount;
      }
      allocated[dimension] = granted;
      clamped[dimension] = granted !== requestedAmount;
    }

    const requestedDeadline = deadlineMs ?? Infinity;
    const effectiveDeadline = Math.min(this.deadlineMs, requestedDeadline);
    clamped.deadlineMs = effectiveDeadline !== requestedDeadline;

    // Reserve finite child ceilings against the parent so siblings cannot oversubscribe.
    for (const dimension of DIMENSIONS) {
      if (this.limit[dimension] !== Infinity && allocated[dimension] !== Infinity) {
        this.reserved[dimension] += allocated[dimension];
      }
    }

    const child = new Budget({
      name,
      parent: this,
      tokens: allocated.tokens,
      costUnits: allocated.costUnits,
      wallMs: allocated.wallMs,
      toolCalls: allocated.toolCalls,
      deadlineMs: effectiveDeadline,
    });
    if (!Object.is(child.limit.tokens, allocated.tokens)) throw new Error('internal allocation mismatch');
    child.requested = requested;
    child.requestedDeadlineMs = requestedDeadline;
    child.clamped = clamped;
    this.children.push(child);
    return child;
  }

  /**
   * Fold this node's actual spend into its parent, release its unused reservation,
   * and close it. Idempotent: closing twice returns false and changes nothing.
   */
  close() {
    if (this.closed) return false;
    const openChildren = this.children.filter((child) => !child.closed);
    if (openChildren.length > 0) {
      throw new Error(
        `cannot close budget "${this.name}" while children are open: ${openChildren.map((c) => c.name).join(', ')}`,
      );
    }
    this.closed = true;
    if (this.parent !== null) {
      for (const dimension of DIMENSIONS) {
        if (this.limit[dimension] !== Infinity && this.parent.limit[dimension] !== Infinity) {
          this.parent.reserved[dimension] -= this.limit[dimension];
          // Guard against floating-point residue from subtracting the same ceilings.
          if (Math.abs(this.parent.reserved[dimension]) < 1e-9) this.parent.reserved[dimension] = 0;
        }
        this.parent.spent[dimension] += this.spent[dimension];
      }
    }
    return true;
  }

  /** Plain-object view for traces and tests. */
  snapshot() {
    return {
      name: this.name,
      limit: { ...this.limit },
      spent: { ...this.spent },
      reserved: { ...this.reserved },
      deadlineMs: this.deadlineMs,
      closed: this.closed,
      children: this.children.map((child) => child.name),
    };
  }
}

export class CancelledError extends Error {
  constructor(scope) {
    super(`scope "${scope.name}" is cancelled (${scope.reason ?? 'no reason recorded'})`);
    this.name = 'CancelledError';
    this.scopeName = scope.name;
    this.reason = scope.reason;
  }
}

/**
 * Cancellation tree. Cancelling a node cancels its whole subtree; cancelling a child
 * never touches its parent or siblings. The first cancellation wins: a later ancestor
 * cancel does not overwrite a descendant's earlier reason or timestamp. Nodes attached
 * to an already-cancelled parent are born cancelled and inherit the root cause.
 *
 * Cancellation is a control signal, not a rollback: committed effects stay committed.
 */
export class CancelScope {
  constructor({ name = 'root', parent = null } = {}) {
    if (typeof name !== 'string' || name.length === 0) throw new TypeError('scope name must be a non-empty string');
    if (parent !== null && !(parent instanceof CancelScope)) throw new TypeError('scope parent must be a CancelScope or null');
    this.name = name;
    this.parent = parent;
    this.children = [];
    this.cancelled = false;
    this.reason = null;
    this.cancelledAtMs = null;
    this.cancelledBy = null;
    this.inherited = false;
    if (parent !== null) {
      parent.children.push(this);
      if (parent.cancelled) {
        this.cancelled = true;
        this.reason = parent.reason;
        this.cancelledAtMs = parent.cancelledAtMs;
        this.cancelledBy = parent.cancelledBy;
        this.inherited = true;
      }
    }
  }

  /** Attach a new child scope; it inherits cancellation if this scope is already cancelled. */
  child(name) {
    return new CancelScope({ name, parent: this });
  }

  /**
   * Cancel this subtree. Returns the nodes newly marked cancelled (already-cancelled
   * nodes are skipped, preserving the first reason). Calling again is a no-op.
   */
  cancel(reason = 'cancelled', { nowMs = 0, source = null } = {}) {
    if (typeof reason !== 'string' || reason.length === 0) throw new TypeError('cancel reason must be a non-empty string');
    assertNonNegativeFinite(nowMs, 'nowMs');
    const newlyCancelled = [];
    const visit = (scope) => {
      if (scope.cancelled) return;
      scope.cancelled = true;
      scope.reason = reason;
      scope.cancelledAtMs = nowMs;
      scope.cancelledBy = source ?? this.name;
      newlyCancelled.push(scope);
      for (const child of scope.children) visit(child);
    };
    visit(this);
    return newlyCancelled;
  }

  /** Throw CancelledError when this scope (or an ancestor) has been cancelled. */
  throwIfCancelled() {
    if (this.cancelled) throw new CancelledError(this);
    return this;
  }
}

export class LeaseHeldError extends Error {
  constructor(key, attemptId, expiresAtMs) {
    super(`key "${key}" is leased by attempt "${attemptId}" until ${expiresAtMs}`);
    this.name = 'LeaseHeldError';
    this.key = key;
    this.attemptId = attemptId;
    this.expiresAtMs = expiresAtMs;
  }
}

export class StaleFenceError extends Error {
  constructor(key, fence, currentFence, attemptId, reason) {
    super(`write for key "${key}" rejected: fence ${fence} (attempt "${attemptId}") is stale; current fence is ${currentFence}${reason ? ` (${reason})` : ''}`);
    this.name = 'StaleFenceError';
    this.key = key;
    this.fence = fence;
    this.currentFence = currentFence;
  }
}

export class DeliveryConflictError extends Error {
  constructor(key, fence, attemptId, detail) {
    super(`write for key "${key}" at fence ${fence} conflicts with an earlier delivery from attempt "${attemptId}": ${detail}`);
    this.name = 'DeliveryConflictError';
    this.key = key;
    this.fence = fence;
    this.attemptId = attemptId;
  }
}

/**
 * Single-writer shared state with fencing tokens and duplicate-delivery dedupe.
 *
 * - `claim(key, {attemptId, ttlMs, nowMs})` grants a lease and a monotonically
 *   increasing fence for that key. While a lease is live (`nowMs < expiresAtMs`),
 *   another claim fails with LeaseHeldError. After expiry a new claim gets a higher
 *   fence; the previous owner's committed write can no longer land.
 * - `commit(key, {attemptId, fence, value, payloadHash})` applies only the current
 *   owner's current fence. A duplicate delivery of the same attempt/fence/payload is
 *   idempotent (applied once, `deduped: true` on repeats). A different payload under
 *   the same attempt/fence is a conflict, not a silent overwrite.
 * - The ordering assumption is a linearizable key-value store or database row that
 *   increments the fence atomically; this in-memory class only models the contract.
 */
export class SharedState {
  constructor() {
    this.slots = new Map();
  }

  slot(key) {
    if (typeof key !== 'string' || key.length === 0) throw new TypeError('key must be a non-empty string');
    let slot = this.slots.get(key);
    if (!slot) {
      slot = {
        key,
        fence: 0,
        current: null,
        appliedCount: 0,
        value: undefined,
        valueFence: null,
        valueAttemptId: null,
        payloadHash: null,
        history: [],
      };
      this.slots.set(key, slot);
    }
    return slot;
  }

  claim(key, { attemptId, ttlMs, nowMs = 0 } = {}) {
    if (typeof attemptId !== 'string' || attemptId.length === 0) throw new TypeError('attemptId must be a non-empty string');
    assertNonNegativeFinite(ttlMs, 'ttlMs');
    if (ttlMs === 0) throw new TypeError('ttlMs must be greater than zero');
    assertNonNegativeFinite(nowMs, 'nowMs');
    const slot = this.slot(key);
    if (slot.current !== null && slot.current.leaseExpiresAtMs > nowMs) {
      throw new LeaseHeldError(key, slot.current.attemptId, slot.current.leaseExpiresAtMs);
    }
    slot.fence += 1;
    slot.current = {
      fence: slot.fence,
      attemptId,
      leaseExpiresAtMs: nowMs + ttlMs,
      committed: false,
    };
    return { key, fence: slot.fence, attemptId, leaseExpiresAtMs: nowMs + ttlMs };
  }

  /**
   * Apply a write from the current lease holder. Returns
   * `{applied, deduped, fence, attemptId, payloadHash, value, appliedCount}`.
   * Duplicate delivery of an already-applied payload returns `{applied: false,
   * deduped: true}` with the stored value and does not increment `appliedCount`.
   */
  commit(key, { attemptId, fence, value, payloadHash } = {}) {
    if (typeof attemptId !== 'string' || attemptId.length === 0) throw new TypeError('attemptId must be a non-empty string');
    if (!Number.isInteger(fence) || fence < 1) throw new TypeError('fence must be a positive integer');
    const slot = this.slot(key);
    if (slot.current === null) {
      throw new StaleFenceError(key, fence, slot.fence, attemptId, 'no lease was claimed');
    }
    if (slot.current.fence !== fence || slot.current.attemptId !== attemptId) {
      // Covers an expired-and-replaced owner (fence behind current), a future/unknown
      // fence, or a different attemptId trying to use someone else's fence.
      throw new StaleFenceError(key, fence, slot.fence, attemptId, 'fence does not belong to this attempt');
    }
    const hash = payloadHash ?? JSON.stringify(value);
    if (typeof hash !== 'string' || hash.length === 0) throw new TypeError('payloadHash must be a non-empty string');
    if (slot.current.committed) {
      if (slot.current.payloadHash !== hash) {
        throw new DeliveryConflictError(key, fence, attemptId, `payload hash ${hash} differs from committed ${slot.current.payloadHash}`);
      }
      return {
        applied: false,
        deduped: true,
        fence,
        attemptId,
        payloadHash: hash,
        value: slot.value,
        appliedCount: slot.appliedCount,
      };
    }
    slot.current.committed = true;
    slot.current.payloadHash = hash;
    slot.value = value;
    slot.valueFence = fence;
    slot.valueAttemptId = attemptId;
    slot.payloadHash = hash;
    slot.appliedCount += 1;
    slot.history.push({ fence, attemptId, payloadHash: hash, value });
    return { applied: true, deduped: false, fence, attemptId, payloadHash: hash, value, appliedCount: slot.appliedCount };
  }

  read(key) {
    const slot = this.slot(key);
    return {
      key,
      fence: slot.fence,
      attemptId: slot.current?.attemptId ?? null,
      leaseExpiresAtMs: slot.current?.leaseExpiresAtMs ?? null,
      // `committed` describes the current fence only; `value` is the latest committed
      // payload and persists across leases, so a new owner cannot silently erase it.
      committed: slot.current?.committed ?? false,
      value: slot.value,
      valueFence: slot.valueFence,
      valueAttemptId: slot.valueAttemptId,
      payloadHash: slot.payloadHash,
      appliedCount: slot.appliedCount,
    };
  }
}

/**
 * Deterministic fan-out join against a deadline.
 *
 * Every subtask is modeled as starting at t=0 with a fixed duration. At `deadlineMs`:
 * - subtasks with `durationMs <= deadlineMs` have completed (the boundary is inclusive);
 * - subtasks with `durationMs > deadlineMs` are missing/timed out;
 * - the join returns `complete` when every required subtask completed, otherwise
 *   `incomplete`; optional missing subtasks are reported in `missing` without failing
 *   the join.
 * `elapsedMs` is the time the join actually waits: the last completion, or the
 * deadline when something is still running. This is an abstract join for accounting;
 * real joins also need cancellation propagation to the straggler (see CancelScope).
 */
export function joinAll(subtasks, { deadlineMs = Infinity } = {}) {
  if (!Array.isArray(subtasks)) throw new TypeError('subtasks must be an array');
  assertLimit(deadlineMs, 'deadlineMs');
  const seenIds = new Set();
  for (const subtask of subtasks) {
    if (subtask === null || typeof subtask !== 'object') throw new TypeError('each subtask must be an object');
    const { id, durationMs, required = true } = subtask;
    if (typeof id !== 'string' || id.length === 0) throw new TypeError('subtask.id must be a non-empty string');
    if (seenIds.has(id)) throw new TypeError(`duplicate subtask id "${id}"`);
    seenIds.add(id);
    assertNonNegativeFinite(durationMs, `subtask ${id} durationMs`);
    if (typeof required !== 'boolean') throw new TypeError(`subtask ${id} required must be a boolean`);
  }
  const ordered = [...subtasks].sort((left, right) => {
    if (left.durationMs !== right.durationMs) return left.durationMs - right.durationMs;
    if (left.id < right.id) return -1;
    return left.id > right.id ? 1 : 0;
  });
  const completed = ordered.filter((subtask) => subtask.durationMs <= deadlineMs);
  const missing = ordered.filter((subtask) => subtask.durationMs > deadlineMs);
  const missingRequired = missing.filter((subtask) => subtask.required !== false);
  const longest = subtasks.length === 0 ? 0 : Math.max(...subtasks.map((subtask) => subtask.durationMs));
  const elapsedMs = Math.min(longest, deadlineMs);
  return {
    status: missingRequired.length === 0 ? 'complete' : 'incomplete',
    elapsedMs,
    timedOut: missing.length > 0,
    completed,
    missing,
    missingRequired,
    ordered,
  };
}
