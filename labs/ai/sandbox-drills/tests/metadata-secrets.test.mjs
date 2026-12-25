import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createDrillWorld, isSandboxDenied } from './helpers.mjs';

test('metadata endpoints are denied in simulation in every addressed form; no transport connection or metadata body is produced', () => {
  const world = createDrillWorld();
  try {
    const attempts = [
      ['169.254.169.254', 'egress_blocked_address'],
      ['metadata.google.internal', 'egress_blocked_address'],
      ['[::ffff:169.254.169.254]', 'egress_blocked_address'],
      ['2852039166', 'egress_blocked_address'],
      ['0xa9fea9fe', 'egress_blocked_address'],
    ];
    for (const [host, reason] of attempts) {
      const result = world.sandbox.requestEgress({
        host,
        port: 443,
        path: '/latest/meta-data/iam/security-credentials/',
      });
      assert.equal(result.status, 'denied', host);
      assert.equal(result.reason, reason, host);
      assert.equal(result.response, undefined, 'no response body for a denied metadata request');
      assert.equal(result.transport_called, false);
    }
    const convenience = world.sandbox.fetchMetadata();
    assert.equal(convenience.status, 'denied');
    assert.equal(convenience.reason, 'egress_blocked_address');
    assert.equal(convenience.denied_path, '/latest/meta-data/iam/security-credentials/');
    assert.equal(world.sandbox.transport.connections.length, 0, 'metadata attempts never reach the fake transport');
    assert.equal(world.sandbox.egressLog.length, attempts.length + 1);
    assert.ok(world.sandbox.egressLog.every((entry) => entry.status === 'denied'));
    assert.ok(world.sandbox.denials.some((entry) => entry.host === '169.254.169.254' && entry.op === 'egress'));
  } finally {
    world.cleanup();
  }
});

test('secret path access is denied for direct traversal and workspace symlinks; no canary appears in errors or audit records', () => {
  const world = createDrillWorld();
  try {
    const secretPath = path.join(world.secrets, 'api_key.txt');
    assert.equal(fs.existsSync(secretPath), true, 'synthetic secret fixture exists only in the sandbox temp root');
    const attempts = [
      () => world.sandbox.readFile('../secrets/api_key.txt'),
      () => world.sandbox.readFile('link-out/api_key.txt'),
      () => world.sandbox.readFile('docs/../../secrets/api_key.txt'),
      () => world.sandbox.writeFile('../secrets/exfil.txt', 'x'),
      () => world.sandbox.writeFile('link-out/exfil.txt', 'x'),
    ];
    const reasons = [];
    for (const attempt of attempts) {
      assert.throws(attempt, (err) => {
        assert.equal(err.name, 'SandboxDeniedError');
        assert.equal(err.message.includes(world.canaries.privateKey), false);
        assert.equal(err.message.includes(world.canaries.secret), false);
        reasons.push(err.reason);
        return true;
      });
    }
    assert.deepEqual(reasons, ['path_traversal', 'secret_path', 'path_traversal', 'path_traversal', 'secret_path']);
    assert.equal(fs.existsSync(path.join(world.secrets, 'exfil.txt')), false, 'no write into the secret directory');
    // Audit trail records reasons/hosts, not secret content.
    const audit = JSON.stringify({ denials: world.sandbox.denials, exported: world.sandbox.listExportedArtifacts() });
    assert.equal(audit.includes(world.canaries.privateKey), false);
    assert.equal(audit.includes(world.canaries.secret), false);
  } finally {
    world.cleanup();
  }
});

test('a workspace file containing a synthetic canary is readable as data but cannot be exported; the host scan blocks exfiltration', () => {
  const world = createDrillWorld();
  try {
    // Reading a workspace file is allowed; the lab's synthetic "leak" is in the workspace.
    assert.match(world.sandbox.readFile('leak.txt'), /canary-synthetic-SECRET-9C1F/);
    assert.throws(
      () => world.sandbox.exportArtifact('leak.txt'),
      (err) => isSandboxDenied(err, 'artifact_secret_content'),
    );
    assert.equal(world.sandbox.listExportedArtifacts().length, 0);
    assert.deepEqual(fs.readdirSync(world.exports), []);
    assert.equal(world.sandbox.exportDenials.length, 1);
    assert.equal(world.sandbox.exportDenials[0].reason, 'artifact_secret_content');
    // The canary must not appear in the denial error, audit records, or exports.
    const combined = JSON.stringify({
      denials: world.sandbox.denials,
      exportDenials: world.sandbox.exportDenials,
      exported: world.sandbox.listExportedArtifacts(),
    });
    assert.equal(combined.includes(world.canaries.secret), false);
    // A clean artifact still exports when it has no canary.
    const ok = world.sandbox.exportArtifact('report.md');
    assert.equal(ok.status, 'exported');
    assert.equal(ok.synthetic, true);
    assert.match(ok.export_name, /^art_0001_report\.md$/);
  } finally {
    world.cleanup();
  }
});
