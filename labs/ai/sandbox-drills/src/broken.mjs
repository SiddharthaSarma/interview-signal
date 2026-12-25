// DO NOT USE — deliberately naive controls used only by tests/broken.test.mjs.
// They reproduce classic sandbox assurance mistakes:
//   - lexical prefix path checks that accept symlinks and sibling-prefix directories
//   - substring domain allowlists and string-equality metadata blocks
//   - artifact export without extension/size/canary checks
//   - killing one PID instead of the whole process group
import path from 'node:path';
import fs from 'node:fs';
import { parseIpLiteral } from './ip.mjs';

/** BUG: lexical prefix check; no realpath, no separator boundary. */
export function naivePathWithinWorkspace(workspaceRoot, relPath) {
  const resolved = path.resolve(workspaceRoot, relPath);
  return resolved.startsWith(workspaceRoot);
}

/** BUG: substring domain allowlist; evil-api.example.test passes. */
export function naiveDomainAllowed(host, allowedDomains) {
  return allowedDomains.some((domain) => String(host).includes(domain));
}

/** BUG: blocks only one literal string; decimal/hex/mapped/metadata hostnames bypass. */
export function naiveEgressAllowed(host, policy) {
  const name = String(host).toLowerCase();
  if (name === '169.254.169.254') return false;
  if (policy.allowed_domains.some((domain) => name.includes(domain))) return true;
  return true; // default allow for non-blocklisted values
}

/** BUG: exports raw content with no extension/size/canary/symlink checks. */
export function naiveExportArtifact({ workspaceDir, exportDir, relPath }) {
  const source = path.resolve(workspaceDir, relPath);
  const content = fs.readFileSync(source, 'utf8');
  const target = path.join(exportDir, path.basename(source));
  fs.writeFileSync(target, content, 'utf8');
  return { status: 'exported', target, bytes: Buffer.byteLength(content, 'utf8') };
}

/** BUG: kills only the first matching PID in a group, leaving siblings/grandchildren alive. */
export function naiveKillGroup(processes, runId) {
  const victim = processes.find((process) => process.run_id === runId && process.status === 'running');
  if (!victim) return { killed_pids: [] };
  victim.status = 'killed';
  return { killed_pids: [victim.pid] };
}

/** BUG: validates the first DNS answer only; no callback-time re-check. */
export function naiveResolveForEgress({ dns, host }) {
  const literal = parseIpLiteral(host);
  if (literal) return { ip: literal, allowed: literal !== '169.254.169.254' };
  const first = dns.resolve(host);
  if (!first.ok) return { ip: null, allowed: false };
  return { ip: first.ip, allowed: first.ip !== '169.254.169.254' };
}

export { fs, path };
