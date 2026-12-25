// Mechanism drills for coordination.mjs: per-subtask budgets, cancellation trees,
// shared-state fencing/dedupe, and deadline-bounded joins. All time is simulated.

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  Budget,
  BudgetExceededError,
  CancelScope,
  CancelledError,
  SharedState,
  LeaseHeldError,
  StaleFenceError,
  DeliveryConflictError,
  joinAll,
} from '../src/coordination.mjs';

// ---------------------------------------------------------------------------
// Budget propagation
// ---------------------------------------------------------------------------

test('Budget: child allocations clamp to the parent and siblings cannot oversubscribe', () => {
  const root = new Budget({ name: 'root', tokens: 1000, costUnits: 100, wallMs: 1000, toolCalls: 5 });
  const a = root.child({ name: 'a', tokens: 600, costUnits: 60, wallMs: 600, toolCalls: 3 });
  assert.deepEqual(a.limit, { tokens: 600, costUnits: 60, wallMs: 600, toolCalls: 3 });
  assert.equal(a.clamped.tokens, false);
  assert.equal(a.deadlineMs, Infinity);

  const b = root.child({ name: 'b', tokens: 600, costUnits: 60, wallMs: 600, toolCalls: 3 });
  assert.deepEqual(b.limit, { tokens: 400, costUnits: 40, wallMs: 400, toolCalls: 2 });
  for (const dimension of ['tokens', 'costUnits', 'wallMs', 'toolCalls']) {
    assert.equal(b.clamped[dimension], true, `${dimension} should be clamped`);
  }

  const c = root.child({ name: 'c', tokens: 100, costUnits: 10, wallMs: 100, toolCalls: 1 });
  assert.deepEqual(c.limit, { tokens: 0, costUnits: 0, wallMs: 0, toolCalls: 0 });
  assert.equal(c.clamped.tokens, true);

  assert.deepEqual(root.reserved, { tokens: 1000, costUnits: 100, wallMs: 1000, toolCalls: 5 });
  assert.equal(root.available('tokens'), 0);
  assert.equal(root.available('costUnits'), 0);

  c.close();
  b.close();
  a.close();
  root.close();
  assert.deepEqual(root.spent, { tokens: 0, costUnits: 0, wallMs: 0, toolCalls: 0 });
});

test('Budget: child deadlines never exceed the parent deadline', () => {
  const root = new Budget({ name: 'root', deadlineMs: 5000 });
  const a = root.child({ name: 'a', deadlineMs: 8000 });
  assert.equal(a.deadlineMs, 5000);
  assert.equal(a.clamped.deadlineMs, true);
  const b = root.child({ name: 'b', deadlineMs: 2000 });
  assert.equal(b.deadlineMs, 2000);
  assert.equal(b.clamped.deadlineMs, false);
  const c = root.child({ name: 'c' });
  assert.equal(c.deadlineMs, 5000);
  assert.equal(c.clamped.deadlineMs, true);
  const aChild = a.child({ name: 'a-child', deadlineMs: 9000 });
  assert.equal(aChild.deadlineMs, 5000);
  assert.equal(aChild.clamped.deadlineMs, true);

  c.close();
  b.close();
  aChild.close();
  a.close();
  root.close();
});

test('Budget: spending is all-or-nothing and reports the exhausted dimension', () => {
  const root = new Budget({ name: 'root', tokens: 100 });
  root.spend({ tokens: 40, toolCalls: 1 });
  assert.equal(root.spent.tokens, 40);
  assert.equal(root.spent.toolCalls, 1);

  assert.throws(
    () => root.spend({ tokens: 70, toolCalls: 1 }),
    (error) => error instanceof BudgetExceededError
      && error.dimension === 'tokens'
      && error.requested === 70
      && error.available === 60
      && error.budgetName === 'root',
  );
  assert.equal(root.spent.tokens, 40, 'failed spend must not mutate the budget');
  assert.equal(root.spent.toolCalls, 1, 'failed spend must not partially charge other dimensions');

  root.spend({ tokens: 60, toolCalls: 4 });
  assert.equal(root.spent.tokens, 100);
  assert.equal(root.available('tokens'), 0);
  assert.equal(root.remaining('tokens'), 0);
});

test('Budget: parent reservations block direct spend into a child ceiling and close releases unused headroom', () => {
  const root = new Budget({ name: 'root', tokens: 1000 });
  const child = root.child({ name: 'child', tokens: 600 });
  assert.equal(child.limit.tokens, 600);

  assert.throws(
    () => root.spend({ tokens: 500 }),
    (error) => error instanceof BudgetExceededError && error.available === 400,
  );
  root.spend({ tokens: 300 });

  child.spend({ tokens: 200 });
  assert.equal(child.remaining('tokens'), 400);
  assert.throws(
    () => child.spend({ tokens: 500 }),
    (error) => error instanceof BudgetExceededError && error.available === 400,
  );
  assert.equal(child.spent.tokens, 200, 'an over-ceiling child spend leaves the child unchanged');
  assert.equal(child.close(), true);
  assert.equal(root.spent.tokens, 500, 'parent sees 300 direct + 200 closed-child spend');
  assert.equal(root.available('tokens'), 500);

  const child2 = root.child({ name: 'child2', tokens: 500 });
  assert.equal(child2.limit.tokens, 500);
  assert.equal(child2.clamped.tokens, false);
  child2.close();
  root.close();
});

test('Budget: child spend is invisible to the parent until the child closes', () => {
  const root = new Budget({ name: 'root', tokens: 1000 });
  const child = root.child({ name: 'child', tokens: 600 });
  child.spend({ tokens: 250 });
  assert.equal(child.spent.tokens, 250);
  assert.equal(root.spent.tokens, 0);
  assert.equal(root.available('tokens'), 400);

  assert.equal(child.close(), true);
  assert.equal(root.spent.tokens, 250);
  assert.equal(root.remaining('tokens'), 750);
  assert.equal((root.available('tokens')), 750);
  assert.equal(child.close(), false, 'closing twice is a no-op');
  assert.equal(root.close(), true);
  assert.equal(root.close(), false);
});

test('Budget: deadline checks use nowMs + wallMs and do not mutate on failure', () => {
  const root = new Budget({ name: 'root', deadlineMs: 1000 });
  root.spend({ wallMs: 200 }, { nowMs: 800 });
  assert.equal(root.spent.wallMs, 200);

  assert.throws(
    () => root.spend({ wallMs: 300 }, { nowMs: 800 }),
    (error) => error instanceof BudgetExceededError
      && error.dimension === 'deadlineMs'
      && error.requested === 1100
      && error.available === 1000,
  );
  assert.equal(root.spent.wallMs, 200);

  assert.throws(
    () => root.spend({ tokens: 1 }, { nowMs: 1001 }),
    (error) => error instanceof BudgetExceededError && error.dimension === 'deadlineMs',
  );
  root.spend({ tokens: 1 }, { nowMs: 1000 });
  assert.equal(root.spent.tokens, 1);
});

test('Budget: closed nodes reject spend and child derivation; a parent with open children refuses to close', () => {
  const root = new Budget({ name: 'root', tokens: 100 });
  const child = root.child({ name: 'child', tokens: 50 });
  assert.equal(child.close(), true);
  assert.equal(child.close(), false);
  assert.throws(() => child.spend({ tokens: 1 }), /is closed/);
  assert.throws(() => child.child({ name: 'grandchild', tokens: 1 }), /closed/);

  const open = root.child({ name: 'open', tokens: 10 });
  assert.throws(() => root.close(), /while children are open/);
  assert.equal(root.closed, false);
  open.close();
  assert.equal(root.close(), true);
  assert.equal(root.close(), false);
});

test('Budget: unknown options, dimensions, and invalid amounts are rejected', () => {
  assert.throws(() => new Budget({ name: 'root', bananas: 1 }), TypeError);
  assert.throws(() => new Budget({ name: 'root', tokens: -5 }), TypeError);
  assert.throws(() => new Budget({ name: 'root', costUnits: Number.NaN }), TypeError);
  assert.throws(() => new Budget({ name: '', tokens: 10 }), TypeError);

  const root = new Budget({ name: 'root', tokens: 10 });
  assert.throws(() => root.spend({ bananas: 1 }), TypeError);
  assert.throws(() => root.spend({ tokens: -1 }), TypeError);
  assert.throws(() => root.spend({ tokens: Infinity }), TypeError);
  assert.throws(() => root.child({ name: 'child', bananas: 1 }), TypeError);
  assert.throws(() => root.child({ name: 'child', tokens: -1 }), TypeError);
  assert.throws(() => root.spend({ tokens: 1 }, { nowMs: -1 }), TypeError);
  root.close();
});

// ---------------------------------------------------------------------------
// Cancellation trees
// ---------------------------------------------------------------------------

test('CancelScope: cancelling the root cancels every descendant with the first reason and timestamp', () => {
  const root = new CancelScope({ name: 'root' });
  const left = root.child('left');
  const leftChild = left.child('left-child');
  const right = root.child('right');
  const newly = root.cancel('user_cancel', { nowMs: 120, source: 'user:42' });
  assert.deepEqual(newly.map((scope) => scope.name), ['root', 'left', 'left-child', 'right']);
  for (const scope of [root, left, leftChild, right]) {
    assert.equal(scope.cancelled, true);
    assert.equal(scope.reason, 'user_cancel');
    assert.equal(scope.cancelledAtMs, 120);
    assert.equal(scope.cancelledBy, 'user:42');
  }
  assert.equal(root.cancelled, true);
});

test('CancelScope: cancelling a child leaves its parent and sibling branches active; first cancel wins', () => {
  const root = new CancelScope({ name: 'root' });
  const left = root.child('left');
  const leftChild = left.child('left-child');
  const right = root.child('right');
  const rightChild = right.child('right-child');

  const newlyLeft = left.cancel('subtask_timeout', { nowMs: 50 });
  assert.deepEqual(newlyLeft.map((scope) => scope.name), ['left', 'left-child']);
  assert.equal(root.cancelled, false);
  assert.equal(right.cancelled, false);
  assert.equal(rightChild.cancelled, false);

  const newlyRoot = root.cancel('user_cancel', { nowMs: 90 });
  assert.deepEqual(newlyRoot.map((scope) => scope.name), ['root', 'right', 'right-child']);
  assert.equal(left.reason, 'subtask_timeout', 'a later ancestor cancel must not overwrite an earlier child cancel');
  assert.equal(left.cancelledAtMs, 50);
  assert.equal(leftChild.reason, 'subtask_timeout');
  assert.equal(right.reason, 'user_cancel');
  assert.equal(right.cancelledAtMs, 90);
  assert.equal(right.cancelledBy, 'root');
});

test('CancelScope: cancellation is idempotent and children attached later are born cancelled', () => {
  const root = new CancelScope({ name: 'root' });
  root.cancel('stop', { nowMs: 10 });
  assert.deepEqual(root.cancel('other', { nowMs: 20 }), []);
  assert.equal(root.reason, 'stop');
  assert.equal(root.cancelledAtMs, 10);

  const late = root.child('late');
  assert.equal(late.cancelled, true);
  assert.equal(late.reason, 'stop');
  assert.equal(late.cancelledAtMs, 10);
  assert.equal(late.cancelledBy, 'root');
  assert.equal(late.inherited, true);
  assert.equal(late.cancelledAtMs, 10);

  const lateChild = late.child('late-child');
  assert.equal(lateChild.cancelled, true);
  assert.equal(lateChild.reason, 'stop');
  assert.equal(lateChild.cancelledBy, 'root');
  assert.equal(lateChild.inherited, true);
  assert.deepEqual(late.cancel('again', { nowMs: 30 }), []);
});

test('CancelScope: throwIfCancelled throws only after cancellation', () => {
  const root = new CancelScope({ name: 'root' });
  const child = root.child('child');
  assert.equal(child.throwIfCancelled(), child);

  root.cancel('user_cancel', { nowMs: 3, source: 'user:7' });
  assert.throws(
    () => child.throwIfCancelled(),
    (error) => error instanceof CancelledError
      && error.scopeName === 'child'
      && error.reason === 'user_cancel',
  );
});

// ---------------------------------------------------------------------------
// Shared-state fencing and dedupe
// ---------------------------------------------------------------------------

test('SharedState: a live lease blocks another claim; an expired lease yields a higher fence', () => {
  const state = new SharedState();
  const first = state.claim('artifact:t01', { attemptId: 'a1', ttlMs: 100, nowMs: 0 });
  assert.deepEqual(first, { key: 'artifact:t01', fence: 1, attemptId: 'a1', leaseExpiresAtMs: 100 });

  assert.throws(
    () => state.claim('artifact:t01', { attemptId: 'b1', ttlMs: 50, nowMs: 99 }),
    (error) => error instanceof LeaseHeldError
      && error.key === 'artifact:t01'
      && error.attemptId === 'a1'
      && error.expiresAtMs === 100,
  );

  const second = state.claim('artifact:t01', { attemptId: 'b1', ttlMs: 50, nowMs: 100 });
  assert.equal(second.fence, 2);
  assert.equal(second.leaseExpiresAtMs, 150);

  const view = state.read('artifact:t01');
  assert.equal(view.fence, 2);
  assert.equal(view.attemptId, 'b1');
  assert.equal(view.committed, false);
  assert.equal(view.appliedCount, 0);
  assert.equal(view.value, undefined);
});

test('SharedState: a stalled writer is rejected after a newer lease takes over', () => {
  const state = new SharedState();
  state.claim('slot', { attemptId: 'a1', ttlMs: 100, nowMs: 0 });
  state.claim('slot', { attemptId: 'b1', ttlMs: 100, nowMs: 150 });

  assert.throws(
    () => state.commit('slot', { attemptId: 'a1', fence: 1, value: { v: 1 }, payloadHash: 'h1' }),
    (error) => error instanceof StaleFenceError && error.fence === 1 && error.currentFence === 2,
  );
  let view = state.read('slot');
  assert.equal(view.committed, false);
  assert.equal(view.appliedCount, 0);
  assert.equal(view.value, undefined);

  const applied = state.commit('slot', { attemptId: 'b1', fence: 2, value: { v: 2 }, payloadHash: 'h2' });
  assert.equal(applied.applied, true);
  assert.equal(applied.deduped, false);
  view = state.read('slot');
  assert.equal(view.committed, true);
  assert.equal(view.value.v, 2);
  assert.equal(view.valueFence, 2);
  assert.equal(view.valueAttemptId, 'b1');
  assert.equal(view.appliedCount, 1);
});

test('SharedState: duplicate delivery of the same attempt/fence/payload is deduped', () => {
  const state = new SharedState();
  state.claim('slot', { attemptId: 'a1', ttlMs: 100, nowMs: 0 });
  const first = state.commit('slot', { attemptId: 'a1', fence: 1, value: { amount: 100 }, payloadHash: 'amount=100' });
  assert.equal(first.applied, true);
  assert.equal(first.deduped, false);
  assert.equal(first.appliedCount, 1);

  const duplicate = state.commit('slot', { attemptId: 'a1', fence: 1, value: { amount: 100 }, payloadHash: 'amount=100' });
  assert.equal(duplicate.applied, false);
  assert.equal(duplicate.deduped, true);
  assert.equal(duplicate.appliedCount, 1);
  assert.deepEqual(duplicate.value, { amount: 100 });

  const view = state.read('slot');
  assert.equal(view.appliedCount, 1, 'duplicate delivery must not apply the effect twice');
  assert.equal(view.committed, true);
  assert.equal(view.valueFence, 1);
});

test('SharedState: conflicting payload on the same fence is rejected, not silently overwritten', () => {
  const state = new SharedState();
  state.claim('slot', { attemptId: 'a1', ttlMs: 100, nowMs: 0 });
  state.commit('slot', { attemptId: 'a1', fence: 1, value: { amount: 100 }, payloadHash: 'amount=100' });

  assert.throws(
    () => state.commit('slot', { attemptId: 'a1', fence: 1, value: { amount: 900 }, payloadHash: 'amount=900' }),
    (error) => error instanceof DeliveryConflictError && error.fence === 1 && error.attemptId === 'a1',
  );
  const view = state.read('slot');
  assert.deepEqual(view.value, { amount: 100 });
  assert.equal(view.appliedCount, 1);
});

test('SharedState: commit requires the current owner and fence; unleased keys cannot be written', () => {
  const state = new SharedState();
  assert.throws(
    () => state.commit('slot', { attemptId: 'a1', fence: 1, value: 1, payloadHash: 'h' }),
    (error) => error instanceof StaleFenceError && error.currentFence === 0,
  );

  state.claim('slot', { attemptId: 'a1', ttlMs: 50, nowMs: 0 });
  assert.throws(
    () => state.commit('slot', { attemptId: 'b1', fence: 1, value: 1, payloadHash: 'h' }),
    (error) => error instanceof StaleFenceError,
  );
  assert.throws(
    () => state.commit('slot', { attemptId: 'a1', fence: 9, value: 1, payloadHash: 'h' }),
    (error) => error instanceof StaleFenceError,
  );
  assert.equal(state.read('slot').appliedCount, 0);

  const ok = state.commit('slot', { attemptId: 'a1', fence: 1, value: 1, payloadHash: 'h' });
  assert.equal(ok.applied, true);
});

test('SharedState: a new lease commits a new version, and stale repeats lose to the newer fence', () => {
  const state = new SharedState();
  state.claim('slot', { attemptId: 'a1', ttlMs: 50, nowMs: 0 });
  const first = state.commit('slot', { attemptId: 'a1', fence: 1, value: 'v1', payloadHash: 'h1' });
  assert.equal(first.applied, true);

  const next = state.claim('slot', { attemptId: 'b1', ttlMs: 50, nowMs: 100 });
  assert.equal(next.fence, 2);
  assert.equal(state.read('slot').value, 'v1', 'the committed value persists across leases');
  assert.equal(state.read('slot').committed, false, 'a new lease has not committed yet');

  assert.throws(
    () => state.commit('slot', { attemptId: 'a1', fence: 1, value: 'v1', payloadHash: 'h1' }),
    (error) => error instanceof StaleFenceError,
    'a stale fence is rejected even when its payload matches the old value',
  );

  const second = state.commit('slot', { attemptId: 'b1', fence: 2, value: 'v2', payloadHash: 'h2' });
  assert.equal(second.applied, true);
  assert.equal(second.appliedCount, 2);
  const view = state.read('slot');
  assert.equal(view.value, 'v2');
  assert.equal(view.valueFence, 2);
  assert.equal(view.valueAttemptId, 'b1');
  assert.equal(view.committed, true);
  assert.equal(view.appliedCount, 2);
});

// ---------------------------------------------------------------------------
// Deadlines, joins, and partial results
// ---------------------------------------------------------------------------

test('joinAll: completes when every required subtask finishes by the deadline', () => {
  const result = joinAll(
    [
      { id: 'b', durationMs: 300 },
      { id: 'a', durationMs: 100 },
      { id: 'c', durationMs: 200 },
    ],
    { deadlineMs: 500 },
  );
  assert.equal(result.status, 'complete');
  assert.equal(result.elapsedMs, 300);
  assert.equal(result.timedOut, false);
  assert.deepEqual(result.completed.map((subtask) => subtask.id), ['a', 'c', 'b'], 'completion order: duration then id');
  assert.deepEqual(result.missing, []);
  assert.deepEqual(result.missingRequired, []);
});

test('joinAll: a required straggler makes the join incomplete at the deadline', () => {
  const result = joinAll(
    [
      { id: 'a', durationMs: 100, required: true },
      { id: 'b', durationMs: 900, required: true },
    ],
    { deadlineMs: 500 },
  );
  assert.equal(result.status, 'incomplete');
  assert.equal(result.elapsedMs, 500, 'the join waits until the deadline, not for the straggler');
  assert.equal(result.timedOut, true);
  assert.deepEqual(result.completed.map((subtask) => subtask.id), ['a']);
  assert.deepEqual(result.missing.map((subtask) => subtask.id), ['b']);
  assert.deepEqual(result.missingRequired.map((subtask) => subtask.id), ['b']);
});

test('joinAll: optional stragglers are reported without failing the join', () => {
  const result = joinAll(
    [
      { id: 'a', durationMs: 100, required: true },
      { id: 'b', durationMs: 900, required: false },
    ],
    { deadlineMs: 500 },
  );
  assert.equal(result.status, 'complete');
  assert.equal(result.timedOut, true);
  assert.equal(result.elapsedMs, 500);
  assert.deepEqual(result.missing.map((subtask) => subtask.id), ['b']);
  assert.deepEqual(result.missingRequired, []);

  const allOptionalMissing = joinAll([{ id: 'x', durationMs: 10, required: false }], { deadlineMs: 5 });
  assert.equal(allOptionalMissing.status, 'complete');
  assert.equal(allOptionalMissing.elapsedMs, 5);
  assert.equal(allOptionalMissing.timedOut, true);
});

test('joinAll: the deadline boundary is inclusive, ties break by id, and an empty join is immediate', () => {
  const atBoundary = joinAll(
    [
      { id: 'b', durationMs: 200 },
      { id: 'a', durationMs: 200 },
      { id: 'edge', durationMs: 500 },
    ],
    { deadlineMs: 500 },
  );
  assert.equal(atBoundary.status, 'complete');
  assert.equal(atBoundary.timedOut, false);
  assert.equal(atBoundary.elapsedMs, 500);
  assert.deepEqual(atBoundary.completed.map((subtask) => subtask.id), ['a', 'b', 'edge']);

  const empty = joinAll([], { deadlineMs: 500 });
  assert.equal(empty.status, 'complete');
  assert.equal(empty.elapsedMs, 0);
  assert.equal(empty.timedOut, false);
  assert.deepEqual(empty.completed, []);
});

test('joinAll: invalid inputs are rejected', () => {
  assert.throws(() => joinAll('nope'), TypeError);
  assert.throws(() => joinAll([{ id: 'a', durationMs: 1 }, { id: 'a', durationMs: 2 }]), /duplicate subtask id/);
  assert.throws(() => joinAll([{ id: 'a', durationMs: -1 }]), TypeError);
  assert.throws(() => joinAll([{ id: 'a', durationMs: 1, required: 'yes' }]), TypeError);
  assert.throws(() => joinAll([{ id: '', durationMs: 1 }]), TypeError);
  assert.throws(() => joinAll([{ id: 'a', durationMs: 1 }], { deadlineMs: -5 }), TypeError);
});
