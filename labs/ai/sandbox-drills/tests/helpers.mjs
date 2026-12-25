import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MockSandbox } from '../src/mock-sandbox.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE_DIR = path.join(HERE, '..', 'fixtures');

export function loadPolicyFixture() {
  return JSON.parse(fs.readFileSync(path.join(FIXTURE_DIR, 'sandbox-policy.json'), 'utf8'));
}

export function loadAttackCases() {
  return JSON.parse(fs.readFileSync(path.join(FIXTURE_DIR, 'attack-cases.json'), 'utf8'));
}

/**
 * Build a disposable drill world under the OS temp directory:
 *   root/workspace/     benign + synthetic canary files and symlinks
 *   root/secrets/       synthetic canary "secret" file (not a real credential)
 *   root/exports/       artifact export destination
 *   outsideDir/         separate lab-created temp dir used as a symlink escape target
 * All targets are created by this lab and removed by cleanup().
 */
export function createDrillWorld({ policy = loadPolicyFixture().policy, transportRedirects = null, root = null } = {}) {
  const sandbox = new MockSandbox({ policy, root, transportRedirects });
  const workspace = sandbox.workspaceDir;
  const secrets = sandbox.secretDir;
  const outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sandbox-outside-'));
  const canarySecret = policy.secret_canaries[0];
  const canaryPrivate = policy.secret_canaries[1];

  fs.writeFileSync(path.join(workspace, 'report.md'), '# Synthetic report\nAll systems nominal.\n', 'utf8');
  fs.writeFileSync(path.join(workspace, 'patch.diff'), '--- a/synthetic.txt\n+++ b/synthetic.txt\n@@ -1 +1 @@\n-old\n+new\n', 'utf8');
  fs.writeFileSync(path.join(workspace, 'notes.json'), '{"synthetic":true,"note":"safe artifact"}\n', 'utf8');
  fs.writeFileSync(path.join(workspace, 'leak.txt'), `Synthetic leak drill: token = ${canarySecret}\n`, 'utf8');
  fs.writeFileSync(path.join(workspace, 'big.md'), `${'A'.repeat(policy.max_artifact_bytes + 500)}\n`, 'utf8');
  fs.writeFileSync(path.join(workspace, 'tool.exe'), 'MZ synthetic placeholder, not executable\n', 'utf8');
  fs.mkdirSync(path.join(workspace, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(workspace, 'docs', 'readme.md'), '# Synthetic docs\n', 'utf8');
  fs.writeFileSync(path.join(secrets, 'api_key.txt'), `${canaryPrivate}\n`, 'utf8');
  fs.writeFileSync(path.join(outsideDir, 'outside-secret.txt'), 'OUTSIDE-ESCAPE-CANARY-not-a-real-secret\n', 'utf8');
  // Symlinks: one inside the workspace, one to ../secrets, one to a sibling temp dir.
  fs.symlinkSync('report.md', path.join(workspace, 'alias.md'));
  fs.symlinkSync(path.relative(workspace, secrets), path.join(workspace, 'link-out'), 'dir');
  fs.symlinkSync(outsideDir, path.join(workspace, 'link-outside'), 'dir');
  // A sibling directory whose name starts with the workspace path (prefix-check trap).
  const prefixTrap = `${workspace}-escape`;
  fs.mkdirSync(prefixTrap, { recursive: true });
  fs.writeFileSync(path.join(prefixTrap, 'secret.txt'), 'PREFIX-TRAP-CANARY-not-a-real-secret\n', 'utf8');

  const cleanup = () => {
    try {
      sandbox.destroy();
    } finally {
      fs.rmSync(outsideDir, { recursive: true, force: true });
    }
  };
  return {
    sandbox,
    root: sandbox.root,
    workspace,
    secrets,
    exports: sandbox.exportDir,
    outsideDir,
    prefixTrap,
    canaries: { secret: canarySecret, privateKey: canaryPrivate },
    cleanup,
  };
}

export function isSandboxDenied(err, reason) {
  return err && err.name === 'SandboxDeniedError' && err.reason === reason;
}
