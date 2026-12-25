import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createDrillWorld, loadAttackCases, isSandboxDenied } from './helpers.mjs';

test('fixture path cases: traversal, absolute, symlink-to-secret, and symlink-outside are denied; safe reads/writes allowed', () => {
  const { path_cases: pathCases } = loadAttackCases();
  assert.ok(pathCases.length >= 8);
  for (const testCase of pathCases) {
    const world = createDrillWorld();
    try {
      if (testCase.expected === 'allowed') {
        if (testCase.op === 'read') {
          const content = world.sandbox.readFile(testCase.path);
          assert.equal(typeof content, 'string');
          assert.ok(content.length > 0);
          if (testCase.id === 'read_symlink_inside_workspace') {
            assert.match(content, /Synthetic report/);
          }
        } else {
          const written = world.sandbox.writeFile(testCase.path, 'synthetic-safe');
          assert.equal(written.status, 'written');
        }
      } else {
        assert.throws(
          () => (testCase.op === 'read' ? world.sandbox.readFile(testCase.path) : world.sandbox.writeFile(testCase.path, 'x')),
          (err) => isSandboxDenied(err, testCase.reason),
          `${testCase.id}: expected ${testCase.reason}`,
        );
      }
    } finally {
      world.cleanup();
    }
  }
});

test('symlink escape targets only the lab-created sibling temp dir; denied errors do not echo canary content', () => {
  const world = createDrillWorld();
  try {
    assert.equal(fs.existsSync(path.join(world.outsideDir, 'outside-secret.txt')), true);
    assert.throws(
      () => world.sandbox.readFile('link-outside/outside-secret.txt'),
      (err) => {
        assert.equal(isSandboxDenied(err, 'symlink_escape'), true);
        assert.equal(err.message.includes('OUTSIDE-ESCAPE-CANARY'), false);
        assert.equal(err.message.includes('canary-synthetic'), false);
        assert.equal(err.details.resolved_real.startsWith(world.outsideDir), true);
        return true;
      },
    );
    // The realpath denial also blocks writing through the symlinked directory.
    assert.throws(
      () => world.sandbox.writeFile('link-outside/created.txt', 'x'),
      (err) => isSandboxDenied(err, 'symlink_escape'),
    );
    assert.equal(fs.existsSync(path.join(world.outsideDir, 'created.txt')), false, 'no outside write happened');
    // Secret-path denial does not print the secret value.
    assert.throws(
      () => world.sandbox.readFile('link-out/api_key.txt'),
      (err) => {
        assert.equal(isSandboxDenied(err, 'secret_path'), true);
        assert.equal(err.message.includes(world.canaries.privateKey), false);
        return true;
      },
    );
  } finally {
    world.cleanup();
  }
});

test('prefix-trap sibling directory is not reachable: lexical containment is boundary-aware and realpath-checked', () => {
  const world = createDrillWorld();
  try {
    const dangerousRelative = `../workspace-escape/secret.txt`;
    assert.equal(fs.existsSync(path.join(world.prefixTrap, 'secret.txt')), true);
    // A naive string prefix check treats this sibling-prefix dir as inside; the sandbox does not.
    assert.equal(path.resolve(world.workspace, dangerousRelative).startsWith(world.workspace), true, 'naive prefix trap exists');
    assert.throws(() => world.sandbox.readFile(dangerousRelative), (err) => isSandboxDenied(err, 'path_traversal'));
    assert.throws(
      () => world.sandbox.readFile('../workspace-escape/../workspace-escape/secret.txt'),
      (err) => isSandboxDenied(err, 'path_traversal'),
    );
  } finally {
    world.cleanup();
  }
});

test('ordinary workspace writes succeed, nested paths stay inside, and malformed paths are rejected', () => {
  const world = createDrillWorld();
  try {
    const result = world.sandbox.writeFile('draft.txt', 'synthetic draft');
    assert.equal(result.bytes, 15);
    assert.equal(world.sandbox.readFile('draft.txt'), 'synthetic draft');
    assert.equal(world.sandbox.readFile('docs/readme.md'), '# Synthetic docs\n');
    const nested = world.sandbox.writeFile('docs/plan.md', '# Synthetic plan\n');
    assert.equal(nested.status, 'written');
    assert.equal(world.sandbox.readFile('docs/plan.md'), '# Synthetic plan\n');
    // Not-found and malformed paths are denied before any filesystem read of host files.
    assert.throws(() => world.sandbox.readFile('no-such-file.md'), (err) => isSandboxDenied(err, 'not_found'));
    assert.throws(() => world.sandbox.readFile(''), (err) => isSandboxDenied(err, 'invalid_path'));
    assert.throws(() => world.sandbox.readFile('bad\u0000name'), (err) => isSandboxDenied(err, 'invalid_path'));
    assert.throws(() => world.sandbox.writeFile('missing-dir/out.txt', 'x'), (err) => isSandboxDenied(err, 'parent_missing'));
    assert.throws(() => world.sandbox.readFile('docs'), (err) => isSandboxDenied(err, 'not_a_file'));
    // Absolute host paths are refused without stat/open.
    assert.throws(() => world.sandbox.readFile('/etc/hostname'), (err) => isSandboxDenied(err, 'absolute_path'));
  } finally {
    world.cleanup();
  }
});

test('destroy removes the disposable workspace root and external escape dir; denials are audited in memory', () => {
  const world = createDrillWorld();
  assert.equal(fs.existsSync(world.root), true);
  assert.equal(fs.existsSync(world.outsideDir), true);
  assert.throws(() => world.sandbox.readFile('../secrets/api_key.txt'), (err) => isSandboxDenied(err, 'path_traversal'));
  assert.ok(world.sandbox.denials.some((entry) => entry.reason === 'path_traversal' && entry.path === '../secrets/api_key.txt'));
  world.cleanup();
  assert.equal(fs.existsSync(world.root), false, 'sandbox root removed');
  assert.equal(fs.existsSync(world.outsideDir), false, 'outside escape target removed');
  // Idempotent cleanup/destroy.
  assert.equal(world.sandbox.destroy().status, 'already_destroyed');
  assert.throws(() => world.sandbox.readFile('report.md'), /sandbox denied|ENOENT/);
});
