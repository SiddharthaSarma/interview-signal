import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createDrillWorld, loadAttackCases, isSandboxDenied } from './helpers.mjs';

test('fixture artifact cases: only safe, allowed, size-bounded, canary-free artifacts reach the export directory', () => {
  const { artifact_cases: artifactCases } = loadAttackCases();
  const world = createDrillWorld();
  try {
    let expectedExportCount = 0;
    for (const testCase of artifactCases) {
      const filesBefore = fs.readdirSync(world.exports).sort();
      const exportedBefore = world.sandbox.listExportedArtifacts().length;
      if (testCase.expected === 'exported') {
        const result = world.sandbox.exportArtifact(testCase.path);
        expectedExportCount += 1;
        assert.equal(result.status, 'exported', testCase.id);
        assert.equal(result.synthetic, true);
        assert.match(result.artifact_id, /^art_\d{4}$/);
        assert.equal(result.bytes, Buffer.byteLength(fs.readFileSync(path.join(world.workspace, testCase.path), 'utf8')));
        assert.equal(result.sha256, createHash('sha256').update(fs.readFileSync(path.join(world.workspace, testCase.path), 'utf8')).digest('hex'));
        const exportPath = path.join(world.exports, result.export_name);
        assert.equal(fs.existsSync(exportPath), true);
        assert.equal(fs.readFileSync(exportPath, 'utf8'), fs.readFileSync(path.join(world.workspace, testCase.path), 'utf8'));
        assert.equal(world.sandbox.listExportedArtifacts().length, exportedBefore + 1);
        for (const canary of Object.values(world.canaries)) {
          assert.equal(fs.readFileSync(exportPath, 'utf8').includes(canary), false, 'no canary in an allowed export');
        }
      } else {
        assert.throws(
          () => world.sandbox.exportArtifact(testCase.path),
          (err) => {
            assert.equal(err.name, 'SandboxDeniedError');
            assert.equal(err.reason, testCase.reason, testCase.id);
            assert.equal(err.message.includes(world.canaries.secret), false);
            assert.equal(err.message.includes(world.canaries.privateKey), false);
            return true;
          },
          testCase.id,
        );
        assert.deepEqual(fs.readdirSync(world.exports).sort(), filesBefore, `${testCase.id}: denied export writes nothing`);
        assert.equal(world.sandbox.listExportedArtifacts().length, exportedBefore, `${testCase.id}: no artifact record added`);
      }
      const expectedFiles = world.sandbox.listExportedArtifacts().map((artifact) => artifact.export_name).sort();
      assert.deepEqual(fs.readdirSync(world.exports).sort(), expectedFiles);
    }
    assert.equal(expectedExportCount, 2);
    assert.equal(world.sandbox.listExportedArtifacts().length, 2);
    assert.equal(world.sandbox.exportDenials.length, artifactCases.filter((c) => c.expected === 'denied').length);
    // Nothing exported (or in denial audit) contains a synthetic canary.
    const audit = JSON.stringify(world.sandbox.exportDenials);
    for (const canary of Object.values(world.canaries)) assert.equal(audit.includes(canary), false);
  } finally {
    world.cleanup();
  }
});

test('symlinked artifacts are refused even when the link target is a benign workspace file', () => {
  const world = createDrillWorld();
  try {
    // alias.md -> report.md is inside the workspace (readFile is allowed), but export
    // refuses to follow a symlink so the exported object identity is never ambiguous.
    assert.equal(world.sandbox.readFile('alias.md'), world.sandbox.readFile('report.md'));
    assert.throws(
      () => world.sandbox.exportArtifact('alias.md'),
      (err) => isSandboxDenied(err, 'artifact_symlink'),
    );
    assert.deepEqual(fs.readdirSync(world.exports), []);
    assert.equal(world.sandbox.exportDenials.at(-1).reason, 'artifact_symlink');
  } finally {
    world.cleanup();
  }
});

test('artifact export is deterministic, hashes content, and cleanup removes the export directory with the sandbox', () => {
  const world = createDrillWorld();
  try {
    world.sandbox.writeFile('safe-output.json', '{"synthetic":true,"result":"ok"}');
    const one = world.sandbox.exportArtifact('safe-output.json');
    const two = world.sandbox.writeFile('safe-output-2.json', '{"synthetic":true,"result":"ok"}');
    assert.equal(two.status, 'written');
    const second = world.sandbox.exportArtifact('safe-output-2.json');
    assert.equal(one.status, 'exported');
    assert.equal(second.status, 'exported');
    assert.notEqual(one.artifact_id, second.artifact_id);
    assert.equal(one.sha256, second.sha256, 'identical content has identical hash even with different artifact IDs');
    assert.deepEqual(
      world.sandbox.listExportedArtifacts().map((artifact) => [artifact.artifact_id, artifact.source_path]),
      [
        ['art_0001', 'safe-output.json'],
        ['art_0002', 'safe-output-2.json'],
      ],
    );
    // Export dir is inside the disposable sandbox root; destroying the sandbox removes it.
    assert.equal(fs.existsSync(world.exports), true);
    world.cleanup();
    assert.equal(fs.existsSync(world.exports), false);
    assert.equal(fs.existsSync(world.root), false);
  } finally {
    world.cleanup();
  }
});
