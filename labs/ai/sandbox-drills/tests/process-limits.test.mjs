import test from 'node:test';
import assert from 'node:assert/strict';
import { createDrillWorld } from './helpers.mjs';

test('process count ceiling: spawns up to max_processes (3), then denies; memory admission is checked too', () => {
  const world = createDrillWorld();
  try {
    assert.equal(world.sandbox.policy.max_processes, 3);
    assert.equal(world.sandbox.policy.memory_limit_mb, 256);
    const p1 = world.sandbox.spawnProcess({ name: 'alpha', memory_mb: 200, run_id: 'run_syn_1' });
    assert.equal(p1.status, 'spawned');
    assert.equal(p1.process.pid, 4000);
    assert.equal(p1.process.synthetic, true);
    assert.equal(world.sandbox.activeProcessCount(), 1);
    assert.equal(world.sandbox.activeMemoryMb(), 200);

    // Memory admission: 200 + 100 > 256, so this is denied before PID allocation.
    const overMemory = world.sandbox.spawnProcess({ name: 'beta', memory_mb: 100, run_id: 'run_syn_1' });
    assert.equal(overMemory.status, 'denied');
    assert.equal(overMemory.reason, 'memory_limit');
    assert.equal(overMemory.used_mb, 200);
    assert.equal(overMemory.requested_mb, 100);
    assert.equal(world.sandbox.activeProcessCount(), 1);

    const p2 = world.sandbox.spawnProcess({ name: 'gamma', memory_mb: 20, run_id: 'run_syn_1' });
    assert.equal(p2.status, 'spawned');
    assert.equal(p2.process.pid, 4001);
    const p3 = world.sandbox.spawnProcess({ name: 'delta', memory_mb: 10, run_id: 'run_syn_1' });
    assert.equal(p3.status, 'spawned');
    assert.equal(world.sandbox.activeProcessCount(), 3);
    assert.equal(world.sandbox.activeMemoryMb(), 230);

    // Process count ceiling: the 4th process is denied even though 10+18 MB would fit.
    const overProcess = world.sandbox.spawnProcess({ name: 'epsilon', memory_mb: 10, run_id: 'run_syn_1' });
    assert.equal(overProcess.status, 'denied');
    assert.equal(overProcess.reason, 'process_limit');
    assert.equal(overProcess.limit, 3);
    assert.equal(overProcess.active_processes, 3);
    assert.equal(world.sandbox.activeProcessCount(), 3, 'denied spawn allocates nothing');

    const report = world.sandbox.cleanup();
    assert.deepEqual(report.groups_killed, ['run_syn_1']);
    assert.deepEqual(report.killed_pids, [4000, 4001, 4002]);
    assert.equal(report.remaining_active_processes, 0);
    assert.equal(report.remaining_active_memory_mb, 0);
    assert.equal(world.sandbox.activeProcessCount(), 0);
    assert.equal(world.sandbox.activeMemoryMb(), 0);
    // Killed processes are retained for audit but are no longer running.
    assert.equal(world.sandbox.processes.size, 3);
    assert.ok([...world.sandbox.processes.values()].every((process) => process.status === 'killed' && process.killed_reason === 'cleanup'));
  } finally {
    world.cleanup();
  }
});

test('memory ceiling: aggregate allocation can be charged; exceeding it OOM-kills the whole process group', () => {
  const world = createDrillWorld();
  try {
    const a = world.sandbox.spawnProcess({ name: 'worker-a', memory_mb: 180, run_id: 'run_oom_1' });
    const b = world.sandbox.spawnProcess({ name: 'worker-b', memory_mb: 40, run_id: 'run_oom_1' });
    assert.equal(a.status, 'spawned');
    assert.equal(b.status, 'spawned');
    assert.equal(world.sandbox.activeMemoryMb(), 220);
    const ok = world.sandbox.chargeMemory(a.process.pid, 30);
    assert.equal(ok.status, 'ok');
    assert.equal(ok.memory_mb, 210);
    assert.equal(world.sandbox.activeMemoryMb(), 250);

    // 250 + 20 > 256: the cgroup-style OOM path kills every process in the group,
    // including the innocent sibling, and releases its memory.
    const oom = world.sandbox.chargeMemory(b.process.pid, 20);
    assert.equal(oom.status, 'oom_killed');
    assert.equal(oom.reason, 'memory_limit');
    assert.equal(oom.memory_limit_mb, 256);
    assert.equal(oom.used_mb, 250);
    assert.equal(oom.requested_extra_mb, 20);
    assert.deepEqual(oom.killed_pids, [4000, 4001]);
    assert.equal(world.sandbox.activeProcessCount(), 0);
    assert.equal(world.sandbox.activeMemoryMb(), 0);
    assert.deepEqual(
      world.sandbox.activeProcesses(),
      [],
    );
    assert.equal(world.sandbox.chargeMemory(a.process.pid, 1).status, 'not_running');
    // A fresh spawn after OOM is admitted because memory was released.
    const fresh = world.sandbox.spawnProcess({ name: 'fresh', memory_mb: 32, run_id: 'run_oom_2' });
    assert.equal(fresh.status, 'spawned');
    assert.equal(world.sandbox.activeProcessCount(), 1);
    assert.equal(world.sandbox.activeMemoryMb(), 32);
    const report = world.sandbox.cleanup();
    assert.deepEqual(report.groups_killed, ['run_oom_2']);
    assert.deepEqual(report.killed_pids, [4002]);
  } finally {
    world.cleanup();
  }
});

test('process-group cleanup kills every group and PID, is idempotent, and blocks later spawns until destroy', () => {
  const world = createDrillWorld();
  try {
    const p1 = world.sandbox.spawnProcess({ name: 'a', memory_mb: 16, run_id: 'run_a' });
    const p2 = world.sandbox.spawnProcess({ name: 'b', memory_mb: 16, run_id: 'run_a' });
    const p3 = world.sandbox.spawnProcess({ name: 'c', memory_mb: 16, run_id: 'run_b' });
    assert.equal(world.sandbox.activeProcessCount(), 3);
    // Killing one group leaves another group's process running.
    const killedA = world.sandbox.killGroup('run_a');
    assert.deepEqual(killedA.killed_pids, [p1.process.pid, p2.process.pid].sort((x, y) => x - y));
    assert.equal(killedA.status, 'group_killed');
    assert.equal(world.sandbox.activeProcessCount(), 1);
    assert.equal(world.sandbox.activeProcesses()[0].pid, p3.process.pid);
    // A process in the killed group cannot be charged; a different group is unaffected.
    assert.equal(world.sandbox.chargeMemory(p1.process.pid, 1).status, 'not_running');
    assert.equal(world.sandbox.chargeMemory(p3.process.pid, 1).status, 'ok');

    const report = world.sandbox.cleanup();
    assert.equal(report.status, 'cleanup_complete');
    assert.deepEqual(report.groups_killed, ['run_b']);
    assert.deepEqual(report.killed_pids, [p3.process.pid]);
    assert.equal(report.remaining_active_processes, 0);
    assert.equal(report.remaining_active_memory_mb, 0);
    assert.equal(world.sandbox.cleanedUp, true);
    const again = world.sandbox.cleanup();
    assert.deepEqual(again.groups_killed, []);
    assert.deepEqual(again.killed_pids, []);
    assert.equal(again.remaining_active_processes, 0);
    assert.equal(world.sandbox.cleanupLog.length, 2, 'cleanup reports are audited');

    // After cleanup the sandbox refuses new processes; cleanup does not delete files.
    assert.throws(
      () => world.sandbox.spawnProcess({ name: 'late', memory_mb: 8, run_id: 'run_late' }),
      (err) => err.name === 'SandboxDeniedError' && err.reason === 'sandbox_cleaned_up',
    );
    assert.equal(world.sandbox.activeProcessCount(), 0);
    // destroy() performs cleanup, removes the root, and makes later operations fail.
    const destroyed = world.sandbox.destroy();
    assert.equal(destroyed.status, 'destroyed');
    assert.equal(destroyed.cleanup.remaining_active_processes, 0);
    assert.throws(() => world.sandbox.spawnProcess({ name: 'after', memory_mb: 1 }), /sandbox destroyed/);
  } finally {
    world.cleanup();
  }
});

test('invalid process/memory inputs are rejected and a single PID kill is not a group kill', () => {
  const world = createDrillWorld();
  try {
    assert.throws(() => world.sandbox.spawnProcess({ memory_mb: 0 }), /positive integer/);
    assert.throws(() => world.sandbox.spawnProcess({ memory_mb: 1.5 }), /positive integer/);
    assert.throws(() => world.sandbox.spawnProcess({ memory_mb: 10, run_id: '' }), /run_id required/);
    assert.equal(world.sandbox.chargeMemory(9999, 1).status, 'not_running');
    const p1 = world.sandbox.spawnProcess({ name: 'a', memory_mb: 16, run_id: 'run_single' });
    const p2 = world.sandbox.spawnProcess({ name: 'b', memory_mb: 16, run_id: 'run_single' });
    const single = world.sandbox.killPid(p1.process.pid);
    assert.equal(single.status, 'killed');
    assert.equal(world.sandbox.activeProcessCount(), 1);
    assert.equal(world.sandbox.activeProcesses()[0].pid, p2.process.pid);
    assert.equal(world.sandbox.killPid(p1.process.pid).status, 'not_running');
    const group = world.sandbox.killGroup('run_single');
    assert.deepEqual(group.killed_pids, [p2.process.pid]);
    assert.equal(world.sandbox.activeProcessCount(), 0);
  } finally {
    world.cleanup();
  }
});
