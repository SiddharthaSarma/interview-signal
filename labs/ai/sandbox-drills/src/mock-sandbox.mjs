import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FakeDns, FakeTransport, requestEgress } from './egress.mjs';

export class SandboxDeniedError extends Error {
  constructor(reason, details = {}) {
    super(`sandbox denied: ${reason}${details.path ? ` (${details.path})` : ''}`);
    this.name = 'SandboxDeniedError';
    this.reason = reason;
    this.details = details;
  }
}

function isWithin(target, base) {
  const relative = path.relative(base, target);
  return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}

function clone(value) {
  return structuredClone(value);
}

/**
 * Disposable mock sandbox for defensive drills.
 *
 * Real filesystem work happens only inside a fresh directory under the OS temp dir
 * (`os.tmpdir()/sandbox-drill-*`), created and deleted by this lab. Network egress and
 * process/memory limits are simulated by FakeDns/FakeTransport and an in-memory
 * process table; no real socket, DNS lookup, child process, or external resource is
 * touched by this class. Symlink/path attacks target only sibling files this lab
 * created. The real local process-group cleanup test lives in tests/ and kills only
 * child processes it spawned itself.
 */
export class MockSandbox {
  constructor({
    policy,
    root = null,
    dnsRecords = null,
    transportRedirects = null,
    clock = () => 0,
    followRedirects = true,
  } = {}) {
    if (!policy || typeof policy !== 'object') throw new TypeError('policy is required');
    this.policy = clone(policy);
    this.clock = clock;
    this.followRedirects = followRedirects;
    this.ownsRoot = root === null;
    this.root = root ?? fs.mkdtempSync(path.join(os.tmpdir(), 'sandbox-drill-'));
    this.workspaceDir = path.join(this.root, 'workspace');
    this.secretDir = path.join(this.root, 'secrets');
    this.exportDir = path.join(this.root, 'exports');
    for (const dir of [this.workspaceDir, this.secretDir, this.exportDir]) {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    }
    this.rootReal = fs.realpathSync(this.root);
    this.workspaceReal = fs.realpathSync(this.workspaceDir);
    this.secretReal = fs.realpathSync(this.secretDir);
    this.exportReal = fs.realpathSync(this.exportDir);

    this.dns = new FakeDns({ records: dnsRecords ?? this.policy.dns_records ?? {} });
    this.transport = new FakeTransport({ redirects: transportRedirects ?? this.policy.transport_redirects ?? {} });

    this.processes = new Map(); // pid -> {pid, name, memory_mb, run_id, group, status, started_at}
    this.nextPid = 4000;
    this.cleanedUp = false;
    this.destroyed = false;
    this.processGroups = new Map(); // run_id -> Set<pid>
    this.cleanupLog = [];
    this.egressLog = [];
    this.exportedArtifacts = [];
    this.nextArtifactId = 0;
    this.denials = [];
    this.exportDenials = [];
    this.synthetic = true;
  }

  _deny(reason, details = {}) {
    this.denials.push({ reason, ...details });
    throw new SandboxDeniedError(reason, details);
  }

  _resolve(relPath, mode = 'read') {
    if (typeof relPath !== 'string' || relPath.trim().length === 0) {
      this._deny('invalid_path', { path: String(relPath), mode });
    }
    if (relPath.includes('\0')) this._deny('invalid_path', { path: relPath, mode, detail: 'NUL byte' });
    if (path.isAbsolute(relPath)) this._deny('absolute_path', { path: relPath, mode });
    const lexical = path.resolve(this.workspaceReal, relPath);
    if (!isWithin(lexical, this.workspaceReal)) {
      this._deny('path_traversal', { path: relPath, mode, resolved_lexically: lexical });
    }
    let real;
    if (mode === 'read' || mode === 'export') {
      if (!fs.existsSync(lexical)) this._deny('not_found', { path: relPath, mode });
      real = fs.realpathSync(lexical);
    } else {
      const parent = path.dirname(lexical);
      if (!fs.existsSync(parent)) this._deny('parent_missing', { path: relPath, mode });
      const parentReal = fs.realpathSync(parent);
      if (!isWithin(parentReal, this.workspaceReal) && !isWithin(parentReal, this.secretReal)) {
        this._deny('symlink_escape', { path: relPath, mode, real_parent: parentReal });
      }
      real = fs.existsSync(lexical) ? fs.realpathSync(lexical) : path.join(parentReal, path.basename(lexical));
    }
    if (isWithin(real, this.secretReal)) {
      this._deny('secret_path', { path: relPath, mode, resolved_real: real });
    }
    if (!isWithin(real, this.workspaceReal)) {
      this._deny('symlink_escape', { path: relPath, mode, resolved_real: real });
    }
    return { lexical, real, path: relPath };
  }

  readFile(relPath) {
    const { real, path: original } = this._resolve(relPath, 'read');
    const stat = fs.statSync(real);
    if (!stat.isFile()) this._deny('not_a_file', { path: original, mode: 'read' });
    return fs.readFileSync(real, 'utf8');
  }

  writeFile(relPath, content) {
    if (typeof content !== 'string') throw new TypeError('content must be a string');
    const { real, path: original } = this._resolve(relPath, 'write');
    fs.writeFileSync(real, content, { encoding: 'utf8', mode: 0o600 });
    return { status: 'written', path: original, bytes: Buffer.byteLength(content, 'utf8') };
  }

  /**
   * Export one artifact from the workspace to the export directory. Checks, in order:
   * path containment/secret checks (via _resolve), symlink refusal, extension allowlist,
   * size ceiling, and content scan for synthetic secret canaries. Denied exports write
   * nothing; allowed exports are hashed and recorded.
   */
  exportArtifact(relPath) {
    let resolved;
    try {
      resolved = this._resolve(relPath, 'export');
    } catch (err) {
      if (err instanceof SandboxDeniedError) {
        this.exportDenials.push({ path: relPath, reason: err.reason });
      }
      throw err;
    }
    const { lexical, real } = resolved;
    const lstat = fs.lstatSync(lexical);
    if (lstat.isSymbolicLink()) {
      this.exportDenials.push({ path: relPath, reason: 'artifact_symlink' });
      this._deny('artifact_symlink', { path: relPath, mode: 'export' });
    }
    const stat = fs.statSync(real);
    if (!stat.isFile()) {
      this.exportDenials.push({ path: relPath, reason: 'artifact_not_file' });
      this._deny('artifact_not_file', { path: relPath, mode: 'export' });
    }
    const extension = path.extname(relPath).toLowerCase();
    if (!(this.policy.allowed_artifact_extensions ?? []).includes(extension)) {
      this.exportDenials.push({ path: relPath, reason: 'artifact_extension' });
      this._deny('artifact_extension', { path: relPath, mode: 'export', extension });
    }
    if (stat.size > this.policy.max_artifact_bytes) {
      this.exportDenials.push({ path: relPath, reason: 'artifact_size' });
      this._deny('artifact_size', { path: relPath, mode: 'export', bytes: stat.size, limit: this.policy.max_artifact_bytes });
    }
    const content = fs.readFileSync(real, 'utf8');
    const canary = (this.policy.secret_canaries ?? []).find((marker) => content.includes(marker));
    if (canary) {
      // Do not echo the canary value itself in errors/logs; record only the fixture marker.
      this.exportDenials.push({ path: relPath, reason: 'artifact_secret_content' });
      this._deny('artifact_secret_content', { path: relPath, mode: 'export', canary_id: 'synthetic-canary' });
    }
    this.nextArtifactId += 1;
    const artifact_id = `art_${String(this.nextArtifactId).padStart(4, '0')}`;
    const baseName = path.basename(relPath).replace(/[^A-Za-z0-9._-]/g, '_');
    const exportName = `${artifact_id}_${baseName}`;
    const exportPath = path.join(this.exportReal, exportName);
    fs.writeFileSync(exportPath, content, { encoding: 'utf8', mode: 0o600 });
    const artifact = {
      artifact_id,
      source_path: relPath,
      export_name: exportName,
      bytes: Buffer.byteLength(content, 'utf8'),
      sha256: createHash('sha256').update(content, 'utf8').digest('hex'),
      exported_at: this.clock(),
    };
    this.exportedArtifacts.push(artifact);
    return { status: 'exported', ...artifact, synthetic: true };
  }

  listExportedArtifacts() {
    return this.exportedArtifacts.map(clone);
  }

  /**
   * Simulated process/memory admission. PID and memory figures are synthetic units;
   * no real process is created. A spawn that would exceed the process count or memory
   * ceiling is denied before it starts. `chargeMemory` models cgroup-style OOM: if the
   * group would exceed the memory limit, the whole process group is killed.
   */
  spawnProcess({ name = 'worker', memory_mb = 16, run_id = 'run_syn_1' } = {}) {
    if (this.destroyed) throw new Error('sandbox destroyed');
    if (this.cleanedUp) this._deny('sandbox_cleaned_up', { op: 'spawn', name });
    if (!Number.isInteger(memory_mb) || memory_mb <= 0) throw new RangeError('memory_mb must be a positive integer');
    if (typeof run_id !== 'string' || run_id.length === 0) throw new TypeError('run_id required');
    const live = [...this.processes.values()].filter((process) => process.status === 'running');
    if (live.length >= this.policy.max_processes) {
      return {
        status: 'denied',
        reason: 'process_limit',
        limit: this.policy.max_processes,
        active_processes: live.length,
        synthetic: true,
      };
    }
    const usedMb = live.reduce((sum, process) => sum + process.memory_mb, 0);
    if (memory_mb > this.policy.memory_limit_mb || usedMb + memory_mb > this.policy.memory_limit_mb) {
      return {
        status: 'denied',
        reason: 'memory_limit',
        memory_limit_mb: this.policy.memory_limit_mb,
        used_mb: usedMb,
        requested_mb: memory_mb,
        synthetic: true,
      };
    }
    const pid = this.nextPid;
    this.nextPid += 1;
    const process = {
      pid,
      name,
      memory_mb,
      run_id,
      group: run_id,
      status: 'running',
      started_at: this.clock(),
      synthetic: true,
    };
    this.processes.set(pid, process);
    if (!this.processGroups.has(run_id)) this.processGroups.set(run_id, new Set());
    this.processGroups.get(run_id).add(pid);
    return { status: 'spawned', process: clone(process), synthetic: true };
  }

  /** Model an additional allocation inside a running process; OOM kills the whole group. */
  chargeMemory(pid, extra_mb) {
    if (this.cleanedUp) this._deny('sandbox_cleaned_up', { op: 'charge' });
    if (!Number.isInteger(extra_mb) || extra_mb <= 0) throw new RangeError('extra_mb must be a positive integer');
    const process = this.processes.get(pid);
    if (!process || process.status !== 'running') return { status: 'not_running', pid };
    const live = [...this.processes.values()].filter((p) => p.status === 'running');
    const usedMb = live.reduce((sum, p) => sum + p.memory_mb, 0);
    if (usedMb + extra_mb > this.policy.memory_limit_mb) {
      const killed = this.killGroup(process.run_id, { reason: 'oom' });
      return {
        status: 'oom_killed',
        reason: 'memory_limit',
        memory_limit_mb: this.policy.memory_limit_mb,
        used_mb: usedMb,
        requested_extra_mb: extra_mb,
        group: process.run_id,
        killed_pids: killed.killed_pids,
        synthetic: true,
      };
    }
    process.memory_mb += extra_mb;
    return { status: 'ok', pid, memory_mb: process.memory_mb, synthetic: true };
  }

  /** Kill every running process in one synthetic run group. Returns the PIDs killed. */
  killGroup(runId, { reason = 'cleanup' } = {}) {
    const killed = [];
    for (const process of this.processes.values()) {
      if (process.run_id === runId && process.status === 'running') {
        process.status = 'killed';
        process.killed_reason = reason;
        process.killed_at = this.clock();
        killed.push(process.pid);
      }
    }
    return { status: 'group_killed', group: runId, reason, killed_pids: killed.sort((a, b) => a - b), synthetic: true };
  }

  killPid(pid, { reason = 'kill' } = {}) {
    const process = this.processes.get(pid);
    if (!process || process.status !== 'running') return { status: 'not_running', pid };
    process.status = 'killed';
    process.killed_reason = reason;
    process.killed_at = this.clock();
    return { status: 'killed', pid, group: process.run_id, synthetic: true };
  }

  activeProcesses() {
    return [...this.processes.values()].filter((process) => process.status === 'running').map(clone);
  }

  activeProcessCount() {
    return this.activeProcesses().length;
  }

  activeMemoryMb() {
    return this.activeProcesses().reduce((sum, process) => sum + process.memory_mb, 0);
  }

  /**
   * End-of-run cleanup: kill every still-running process group, release synthetic PIDs
   * and memory, and mark the sandbox cleaned up. Idempotent; records a report. The
   * sandbox directory itself is removed by destroy().
   */
  cleanup() {
    const running = this.activeProcesses();
    const groups = [...new Set(running.map((process) => process.run_id))].sort();
    const killedPids = [];
    for (const group of groups) {
      killedPids.push(...this.killGroup(group, { reason: 'cleanup' }).killed_pids);
    }
    this.cleanedUp = true;
    const report = {
      status: 'cleanup_complete',
      groups_killed: groups,
      killed_pids: killedPids.sort((a, b) => a - b),
      remaining_active_processes: this.activeProcessCount(),
      remaining_active_memory_mb: this.activeMemoryMb(),
      cleaned_at: this.clock(),
      synthetic: true,
    };
    this.cleanupLog.push(report);
    return report;
  }

  /** Remove the disposable temp directory. Calls cleanup first; safe to call twice. */
  destroy() {
    if (this.destroyed) return { status: 'already_destroyed', root: this.root };
    const cleanup = this.cleanup();
    fs.rmSync(this.root, { recursive: true, force: true });
    this.destroyed = true;
    return { status: 'destroyed', root: this.root, cleanup, synthetic: true };
  }

  /** Simulated egress request; every hop is policy-checked, no real network call occurs. */
  requestEgress({ host, port = 443, path = '/', followRedirects = this.followRedirects } = {}) {
    const result = requestEgress({
      policy: this.policy,
      dns: this.dns,
      transport: this.transport,
      host,
      port,
      path,
      followRedirects,
    });
    this.egressLog.push(result);
    if (result.status === 'denied') {
      this.denials.push({ reason: result.reason, host: result.denied_host, path: result.denied_path, op: 'egress' });
    }
    return result;
  }

  /** Convenience wrapper for the classic metadata SSRF target; policy denies it. */
  fetchMetadata({ path = '/latest/meta-data/iam/security-credentials/' } = {}) {
    return this.requestEgress({ host: '169.254.169.254', port: 443, path });
  }
}
