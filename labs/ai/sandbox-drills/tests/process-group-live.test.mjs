import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';

// Live local POSIX process-group test. Safety boundary:
// - It spawns only `node` children of this test process, with `detached: true` so the
//   direct child becomes its own session/process-group leader (setsid). The group ID is
//   that child's PID, so `process.kill(-pid, ...)` targets only this lab's child and its
//   grandchild, never the test runner, the shell, or any external service.
// - No network, no files outside the OS temp/process table, nothing privileged.
// - Every spawned PID is killed in finally blocks even if an assertion fails.
// - Skipped on Windows (no POSIX process groups/signals).

const SCRIPT = String.raw`
const { spawn } = require('node:child_process');
const grandchild = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000);'], { stdio: 'ignore' });
process.stdout.write(JSON.stringify({ parent_pid: process.pid, grandchild_pid: grandchild.pid }) + '\n');
setInterval(() => {}, 1000);
`;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    if (err.code === 'ESRCH') return false;
    if (err.code === 'EPERM') return true;
    throw err;
  }
}

function signalGroup(pid, signal = 'SIGKILL') {
  try {
    process.kill(-pid, signal);
    return true;
  } catch (err) {
    if (err.code === 'ESRCH') return false;
    throw err;
  }
}

function signalPid(pid, signal = 'SIGKILL') {
  try {
    process.kill(pid, signal);
    return true;
  } catch (err) {
    if (err.code === 'ESRCH') return false;
    throw err;
  }
}

async function waitDead(pid, timeoutMs = 5_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!isAlive(pid)) return true;
    await sleep(25);
  }
  return !isAlive(pid);
}

async function spawnOwnProcessGroup() {
  const child = spawn(process.execPath, ['-e', SCRIPT], {
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk) => {
    stderr += chunk;
  });
  const exitPromise = new Promise((resolve) => child.once('exit', (code, signal) => resolve({ code, signal })));
  const line = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timed out waiting for child pid line; stderr=${stderr}`)), 5_000);
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
      const newline = stdout.indexOf('\n');
      if (newline !== -1) {
        clearTimeout(timer);
        resolve(stdout.slice(0, newline));
      }
    });
    child.once('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
  const info = JSON.parse(line);
  assert.equal(info.parent_pid, child.pid, 'direct child PID matches the reported parent PID');
  assert.ok(Number.isInteger(info.grandchild_pid) && info.grandchild_pid > 1, 'grandchild PID reported');
  return { child, parentPid: info.parent_pid, grandchildPid: info.grandchild_pid, exitPromise };
}

async function cleanup({ parentPid, grandchildPid, child, exitPromise }) {
  if (parentPid) signalGroup(parentPid);
  if (grandchildPid) signalPid(grandchildPid);
  if (parentPid) signalPid(parentPid);
  const budget = Date.now() + 3_000;
  while (Date.now() < budget && ((parentPid && isAlive(parentPid)) || (grandchildPid && isAlive(grandchildPid)))) {
    if (parentPid) signalGroup(parentPid);
    if (grandchildPid) signalPid(grandchildPid);
    await sleep(25);
  }
  if (child && !child.killed) {
    await Promise.race([exitPromise, sleep(1_000)]).catch(() => {});
    child.stdout?.destroy();
    child.stderr?.destroy();
  }
}

test(
  'live local POSIX process-group cleanup: killing the group ends both the child and its grandchild',
  { skip: process.platform === 'win32' ? 'POSIX process groups only' : false, timeout: 20_000 },
  async () => {
    const group = await spawnOwnProcessGroup();
    try {
      await sleep(100);
      assert.equal(isAlive(group.parentPid), true, 'own child is running');
      assert.equal(isAlive(group.grandchildPid), true, 'own grandchild is running in the same process group');
      assert.notEqual(group.parentPid, process.pid);
      assert.notEqual(group.grandchildPid, process.pid);
      assert.equal(signalGroup(group.parentPid, 'SIGKILL'), true, 'kill the child process group');
      const parentDead = await waitDead(group.parentPid);
      const grandchildDead = await waitDead(group.grandchildPid);
      assert.equal(parentDead, true, 'process-group leader exited');
      assert.equal(grandchildDead, true, 'grandchild in the group was cleaned up too');
      const exit = await Promise.race([group.exitPromise, sleep(3_000).then(() => ({ timedOut: true }))]);
      assert.equal(exit.timedOut, undefined, 'child exit was observed');
      assert.equal(exit.signal, 'SIGKILL');
    } finally {
      await cleanup(group);
    }
  },
);

test(
  'live local POSIX process-group cleanup: killing only the leader PID leaves the grandchild alive until the group is killed',
  { skip: process.platform === 'win32' ? 'POSIX process groups only' : false, timeout: 20_000 },
  async () => {
    const group = await spawnOwnProcessGroup();
    try {
      await sleep(100);
      assert.equal(isAlive(group.parentPid), true);
      assert.equal(isAlive(group.grandchildPid), true);
      // Naive cleanup: kill only the direct child PID. The grandchild is reparented and
      // keeps running (it is still a member of the same process group).
      signalPid(group.parentPid, 'SIGKILL');
      await Promise.race([group.exitPromise, sleep(3_000)]);
      assert.equal(await waitDead(group.parentPid), true, 'leader died from the single-PID kill');
      await sleep(150);
      assert.equal(isAlive(group.grandchildPid), true, 'grandchild survived the leader-only kill');
      // Reference cleanup: kill the whole process group (the group still exists while
      // the grandchild is a member), which ends the orphan.
      assert.equal(signalGroup(group.parentPid, 'SIGKILL'), true, 'group remains addressable while a member lives');
      assert.equal(await waitDead(group.grandchildPid), true, 'grandchild is cleaned up by the group kill');
    } finally {
      await cleanup(group);
    }
  },
);
