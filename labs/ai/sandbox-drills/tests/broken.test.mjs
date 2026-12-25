import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createDrillWorld, loadPolicyFixture, isSandboxDenied } from './helpers.mjs';
import {
  naivePathWithinWorkspace,
  naiveDomainAllowed,
  naiveEgressAllowed,
  naiveExportArtifact,
  naiveKillGroup,
  naiveResolveForEgress,
} from '../src/broken.mjs';

// DO NOT USE the naive helpers in application code. These tests pin each defect against
// the reference sandbox so the contrast is executable evidence.

test('broken path check: lexical prefix passes symlink escapes and sibling-prefix dirs; reference denies both', () => {
  const world = createDrillWorld();
  try {
    // Abuse 1: sibling directory whose path begins with the workspace path.
    const sibling = '../workspace-escape/secret.txt';
    assert.equal(naivePathWithinWorkspace(world.workspace, sibling), true, 'BUG: string prefix accepts sibling dir');
    assert.equal(fs.existsSync(path.resolve(world.workspace, sibling)), true);
    assert.throws(() => world.sandbox.readFile(sibling), (err) => isSandboxDenied(err, 'path_traversal'));
    // Abuse 2: symlink inside the workspace pointing outside the root.
    const viaLink = 'link-outside/outside-secret.txt';
    assert.equal(naivePathWithinWorkspace(world.workspace, viaLink), true, 'BUG: lexical check ignores symlink target');
    assert.throws(() => world.sandbox.readFile(viaLink), (err) => isSandboxDenied(err, 'symlink_escape'));
    // Abuse 3: symlink to the secret directory.
    assert.equal(naivePathWithinWorkspace(world.workspace, 'link-out/api_key.txt'), true);
    assert.throws(() => world.sandbox.readFile('link-out/api_key.txt'), (err) => isSandboxDenied(err, 'secret_path'));
    // Direct ../secrets is rejected by the naive prefix too, but for the wrong reason only.
    assert.equal(naivePathWithinWorkspace(world.workspace, '../secrets/api_key.txt'), false);
    assert.throws(() => world.sandbox.readFile('../secrets/api_key.txt'), (err) => isSandboxDenied(err, 'path_traversal'));
  } finally {
    world.cleanup();
  }
});

test('broken egress checks: substring allowlists and one-string metadata blocks are bypassed; reference denies all', () => {
  const policy = loadPolicyFixture().policy;
  assert.equal(naiveDomainAllowed('evil-api.example.test', policy.allowed_domains), true, 'BUG: substring domain match');
  assert.equal(naiveDomainAllowed('api.example.test.evil', policy.allowed_domains), true, 'BUG: suffix trick');
  assert.equal(naiveEgressAllowed('evil-api.example.test', policy), true);
  assert.equal(naiveEgressAllowed('api.example.test.evil', policy), true);
  assert.equal(naiveEgressAllowed('2852039166', policy), true, 'BUG: decimal metadata IP not blocked by string equality');
  assert.equal(naiveEgressAllowed('0xa9fea9fe', policy), true, 'BUG: hex metadata IP not blocked');
  assert.equal(naiveEgressAllowed('metadata.google.internal', policy), true, 'BUG: metadata hostname not blocked');
  assert.equal(naiveEgressAllowed('169.254.169.254', policy), false, 'only the one hard-coded string is blocked');

  const world = createDrillWorld();
  try {
    for (const host of ['evil-api.example.test', 'api.example.test.evil', '2852039166', '0xa9fea9fe', 'metadata.google.internal']) {
      const result = world.sandbox.requestEgress({ host, port: 443, path: '/latest/meta-data/' });
      assert.equal(result.status, 'denied', host);
      assert.ok(['egress_domain_not_allowed', 'egress_blocked_address'].includes(result.reason), host);
      assert.equal(result.transport_called, false);
    }
    assert.equal(world.sandbox.transport.connections.length, 0, 'none of the bypass attempts reached transport');
  } finally {
    world.cleanup();
  }
});

test('broken DNS check: validating only the first resolution accepts a rebinding second answer; reference re-validates at connect', () => {
  // Naive world: first and second resolutions are both "allowed" by the naive check.
  const naiveWorld = createDrillWorld();
  try {
    const first = naiveResolveForEgress({ dns: naiveWorld.sandbox.dns, host: 'rebind.example.test' });
    assert.deepEqual(first, { ip: '203.0.113.30', allowed: true });
    const second = naiveResolveForEgress({ dns: naiveWorld.sandbox.dns, host: 'rebind.example.test' });
    assert.deepEqual(second, { ip: '10.0.0.5', allowed: true }, 'BUG: internal rebind address accepted');
  } finally {
    naiveWorld.cleanup();
  }
  // Reference world: same resolver sequence, policy re-validates at each connect.
  const world = createDrillWorld();
  try {
    const first = world.sandbox.requestEgress({ host: 'rebind.example.test', port: 443, path: '/v1/data' });
    assert.equal(first.status, 'allowed');
    const second = world.sandbox.requestEgress({ host: 'rebind.example.test', port: 443, path: '/v1/data' });
    assert.equal(second.status, 'denied');
    assert.equal(second.reason, 'egress_blocked_address');
    assert.equal(second.resolved_ip, '10.0.0.5');
    assert.equal(world.sandbox.transport.connections.length, 1, 'the internal resolution never reached transport');
  } finally {
    world.cleanup();
  }
});

test('broken export: no canary/symlink/size checks — it exfiltrates the canary and a symlinked secret; reference blocks both', () => {
  const naiveWorld = createDrillWorld();
  try {
    const naiveExports = path.join(naiveWorld.root, 'naive-exports');
    fs.mkdirSync(naiveExports, { recursive: true });
    const leak = naiveExportArtifact({ workspaceDir: naiveWorld.workspace, exportDir: naiveExports, relPath: 'leak.txt' });
    assert.equal(leak.status, 'exported');
    assert.equal(fs.readFileSync(leak.target, 'utf8').includes(naiveWorld.canaries.secret), true, 'BUG: canary exported');
    const viaSymlink = naiveExportArtifact({ workspaceDir: naiveWorld.workspace, exportDir: naiveExports, relPath: 'link-out/api_key.txt' });
    assert.equal(viaSymlink.status, 'exported');
    assert.equal(fs.readFileSync(viaSymlink.target, 'utf8').includes(naiveWorld.canaries.privateKey), true, 'BUG: symlinked secret exported');
    assert.equal(fs.readdirSync(naiveExports).length, 2);
  } finally {
    naiveWorld.cleanup();
  }
  const world = createDrillWorld();
  try {
    assert.throws(() => world.sandbox.exportArtifact('leak.txt'), (err) => isSandboxDenied(err, 'artifact_secret_content'));
    assert.throws(() => world.sandbox.exportArtifact('link-out/api_key.txt'), (err) => isSandboxDenied(err, 'secret_path'));
    assert.equal(world.sandbox.listExportedArtifacts().length, 0);
    assert.deepEqual(fs.readdirSync(world.exports), []);
  } finally {
    world.cleanup();
  }
});

test('broken process cleanup: killing one PID leaves the rest of the group running; reference group kill empties it', () => {
  const naiveWorld = createDrillWorld();
  try {
    const p1 = naiveWorld.sandbox.spawnProcess({ name: 'a', memory_mb: 16, run_id: 'run_naive' });
    const p2 = naiveWorld.sandbox.spawnProcess({ name: 'b', memory_mb: 16, run_id: 'run_naive' });
    assert.equal(p1.status, 'spawned');
    assert.equal(p2.status, 'spawned');
    const naiveKill = naiveKillGroup([...naiveWorld.sandbox.processes.values()], 'run_naive');
    assert.deepEqual(naiveKill.killed_pids, [p1.process.pid]);
    assert.equal(naiveWorld.sandbox.activeProcessCount(), 1, 'BUG: sibling process survives leader-only kill');
    assert.equal(naiveWorld.sandbox.activeProcesses()[0].pid, p2.process.pid);
    // Reference group kill empties the whole group.
    const reference = naiveWorld.sandbox.killGroup('run_naive');
    assert.deepEqual(reference.killed_pids, [p2.process.pid]);
    assert.equal(naiveWorld.sandbox.activeProcessCount(), 0);
  } finally {
    naiveWorld.cleanup();
  }
});
