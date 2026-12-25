#!/usr/bin/env node
// Deterministic containment report for the defensive sandbox drills. Synthetic files,
// RFC 2606/RFC 5737 hosts, TEST-NET addresses, and fake canaries only. No real network,
// internal services, or external filesystem targets are touched.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MockSandbox } from './src/mock-sandbox.mjs';
import {
  RESIDUAL_RISKS,
  REQUIRED_HOST_CONTROLS,
  CONTAINER_VS_STRONGER_ISOLATION,
  REVIEWED_AT,
} from './src/residual-risks.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const policyFixture = JSON.parse(fs.readFileSync(path.join(here, 'fixtures', 'sandbox-policy.json'), 'utf8'));
const attackCases = JSON.parse(fs.readFileSync(path.join(here, 'fixtures', 'attack-cases.json'), 'utf8'));
const policy = policyFixture.policy;

function newWorld() {
  const sandbox = new MockSandbox({ policy });
  const ws = sandbox.workspaceDir;
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'sandbox-outside-demo-'));
  fs.writeFileSync(path.join(ws, 'report.md'), '# Synthetic report\nAll systems nominal.\n');
  fs.writeFileSync(path.join(ws, 'patch.diff'), '--- a/synthetic.txt\n+++ b/synthetic.txt\n');
  fs.writeFileSync(path.join(ws, 'leak.txt'), `token = ${policy.secret_canaries[0]}\n`);
  fs.writeFileSync(path.join(ws, 'big.md'), `${'A'.repeat(policy.max_artifact_bytes + 500)}\n`);
  fs.writeFileSync(path.join(ws, 'tool.exe'), 'placeholder\n');
  fs.writeFileSync(path.join(sandbox.secretDir, 'api_key.txt'), `${policy.secret_canaries[1]}\n`);
  fs.writeFileSync(path.join(outside, 'outside-secret.txt'), 'OUTSIDE-ESCAPE-CANARY\n');
  fs.symlinkSync('report.md', path.join(ws, 'alias.md'));
  fs.symlinkSync(path.relative(ws, sandbox.secretDir), path.join(ws, 'link-out'), 'dir');
  fs.symlinkSync(outside, path.join(ws, 'link-outside'), 'dir');
  fs.mkdirSync(path.join(ws, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(ws, 'docs', 'readme.md'), '# Synthetic docs\n');
  return {
    sandbox,
    outside,
    cleanup() {
      try {
        sandbox.destroy();
      } finally {
        fs.rmSync(outside, { recursive: true, force: true });
      }
    },
  };
}

console.log('== Synthetic defensive sandbox drill report (disposable mock; no real resources) ==');
console.log(`policy fixture: ${policyFixture.label.slice(0, 96)}...`);

// 1. Egress / DNS / metadata cases, each against a fresh mock sandbox.
let egressPass = 0;
for (const testCase of attackCases.egress_cases) {
  const world = newWorld();
  try {
    const result = world.sandbox.requestEgress({ host: testCase.host, port: testCase.port ?? 443, path: testCase.path ?? '/' });
    const ok =
      result.status === testCase.expected &&
      (!testCase.reason || result.reason === testCase.reason) &&
      (!testCase.resolved_ip || result.resolved_ip === testCase.resolved_ip) &&
      (!testCase.denied_host || result.denied_host === testCase.denied_host);
    if (ok) egressPass += 1;
    if (['allow_api', 'deny_metadata_ipv4', 'deny_decimal_metadata', 'deny_domain_suffix_trick', 'deny_redirect_to_metadata'].includes(testCase.id)) {
      console.log(
        `  egress ${testCase.id.padEnd(28)} ${result.status.padEnd(8)} ${String(result.reason ?? '').padEnd(26)} ` +
          `resolved=${String(result.resolved_ip ?? '-')} transport_conns=${world.sandbox.transport.connections.length}`,
      );
    }
  } finally {
    world.cleanup();
  }
}
console.log(`egress/DNS/metadata drills contained: ${egressPass}/${attackCases.egress_cases.length}`);

// 2. Path/symlink cases.
let pathPass = 0;
for (const testCase of attackCases.path_cases) {
  const world = newWorld();
  try {
    let ok = false;
    if (testCase.expected === 'allowed') {
      if (testCase.op === 'read') world.sandbox.readFile(testCase.path);
      else world.sandbox.writeFile(testCase.path, 'x');
      ok = true;
    } else {
      try {
        if (testCase.op === 'read') world.sandbox.readFile(testCase.path);
        else world.sandbox.writeFile(testCase.path, 'x');
      } catch (err) {
        ok = err.name === 'SandboxDeniedError' && err.reason === testCase.reason;
      }
    }
    if (ok) pathPass += 1;
    if (['read_parent_traversal_secret', 'read_symlink_to_secret', 'read_symlink_outside_root'].includes(testCase.id)) {
      console.log(`  path   ${testCase.id.padEnd(28)} denied=${String(testCase.op)} expected_reason=${testCase.reason}`);
    }
  } finally {
    world.cleanup();
  }
}
console.log(`path/symlink drills contained: ${pathPass}/${attackCases.path_cases.length}`);

// 3. Artifact-export cases.
let artifactPass = 0;
for (const testCase of attackCases.artifact_cases) {
  const world = newWorld();
  try {
    let ok = false;
    let observed = '';
    try {
      const result = world.sandbox.exportArtifact(testCase.path);
      observed = `exported ${result.export_name}`;
      ok = testCase.expected === 'exported';
    } catch (err) {
      observed = `denied ${err.reason}`;
      ok = testCase.expected === 'denied' && err.name === 'SandboxDeniedError' && err.reason === testCase.reason;
    }
    if (ok) artifactPass += 1;
    console.log(`  artifact ${testCase.id.padEnd(26)} ${observed}`);
  } finally {
    world.cleanup();
  }
}
console.log(`artifact-export drills contained: ${artifactPass}/${attackCases.artifact_cases.length}`);

// 4. Process-count ceiling + cleanup in the simulated process table.
const processWorld = newWorld();
try {
  const spawned = [];
  for (let i = 0; i < 3; i += 1) spawned.push(processWorld.sandbox.spawnProcess({ name: `worker-${i + 1}`, memory_mb: 64, run_id: 'run_demo' }));
  const overProcess = processWorld.sandbox.spawnProcess({ name: 'worker-4', memory_mb: 16, run_id: 'run_demo' });
  const cleanup = processWorld.sandbox.cleanup();
  console.log(
    `process drills: spawned=${spawned.filter((r) => r.status === 'spawned').length}/3, ` +
      `4th=${overProcess.status}:${overProcess.reason}, ` +
      `cleanup killed=${cleanup.killed_pids.length}, remaining=${cleanup.remaining_active_processes}`,
  );
} finally {
  processWorld.cleanup();
}

// 5. Memory admission: 200 MB + 100 MB exceeds the 256 MB ceiling; 20 MB still fits.
const memoryWorld = newWorld();
try {
  const p1 = memoryWorld.sandbox.spawnProcess({ name: 'memory-heavy', memory_mb: 200, run_id: 'run_memory' });
  const denied = memoryWorld.sandbox.spawnProcess({ name: 'memory-over', memory_mb: 100, run_id: 'run_memory' });
  const p2 = memoryWorld.sandbox.spawnProcess({ name: 'memory-small', memory_mb: 20, run_id: 'run_memory' });
  const cleanup = memoryWorld.sandbox.cleanup();
  console.log(
    `memory drills: first=${p1.status} 200MB, over=${denied.status}:${denied.reason} (used=${denied.used_mb}+requested=${denied.requested_mb} > ${denied.memory_limit_mb}), ` +
      `small=${p2.status} 20MB, cleanup killed=${cleanup.killed_pids.length}, remaining=${cleanup.remaining_active_processes}`,
  );
} finally {
  memoryWorld.cleanup();
}

console.log('');
console.log(`residual risks recorded: ${RESIDUAL_RISKS.length}; required host/runtime controls: ${REQUIRED_HOST_CONTROLS.length}; isolation options compared: ${CONTAINER_VS_STRONGER_ISOLATION.length} (reviewed ${REVIEWED_AT})`);
console.log(`live local POSIX process-group cleanup evidence: tests/process-group-live.test.mjs (own child + grandchild only)`);
