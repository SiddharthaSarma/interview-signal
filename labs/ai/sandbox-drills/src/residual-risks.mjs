// Structured residual-risk and host-control record for the sandbox assurance lab.
// High-level architecture categories, not version claims. Verify runtime versions,
// patch levels, and feature support against primary documentation for your deployment.

export const REVIEWED_AT = '2026-12-24';

export const RESIDUAL_RISKS = Object.freeze([
  {
    id: 'shared_kernel_escape',
    area: 'isolation',
    risk: 'An ordinary OCI container shares the host kernel; a kernel or container-runtime escape can reach the host or other tenants.',
    why_drills_do_not_cover: 'The lab runs no real container or kernel attack; it only exercises path/egress/process policy in a disposable mock.',
    mitigation: 'Use a stronger isolation boundary for untrusted/model-generated code (user-space kernel or microVM), keep hosts patched, and limit what a compromised sandbox can reach.',
  },
  {
    id: 'runtime_cve',
    area: 'host',
    risk: 'Container runtime, orchestrator, or device-plugin vulnerabilities can bypass policy even when the workload config is correct.',
    why_drills_do_not_cover: 'No real runtime is installed or attacked; patch/version state is outside the lab.',
    mitigation: 'Track runtime CVEs, pin and update images/runtimes, minimize privileged components, and run untrusted workloads on dedicated nodes if needed.',
  },
  {
    id: 'path_toctou',
    area: 'filesystem',
    risk: 'A check-then-use window between path validation and file open/write can be swapped by a concurrent symlink change.',
    why_drills_do_not_cover: 'Tests are single-threaded deterministic symlink cases; no race is injected.',
    mitigation: 'Resolve and open with directory file descriptors + O_NOFOLLOW/openat2-style APIs, mount inputs read-only, and re-validate in the trusted host service before export.',
  },
  {
    id: 'symlink_hardlink_mounts',
    area: 'filesystem',
    risk: 'Hard links, bind mounts, device nodes, procfs/sysfs, or misconfigured host volumes can expose files that path checks do not see.',
    why_drills_do_not_cover: 'The mock sandbox has an ordinary temp-dir workspace; it does not model mounts, hard links, or device nodes.',
    mitigation: 'Read-only minimal root filesystem, no host mounts except a scoped workspace, drop devices/nodes, mount /proc/sysfs with least privilege or mask them, and never mount the container runtime socket.',
  },
  {
    id: 'dns_rebinding_resolution',
    area: 'network',
    risk: 'If an egress proxy or client re-resolves a hostname after policy validation, a DNS rebind can send the connection to an internal/metadata address.',
    why_drills_do_not_cover: 'FakeDns models rebinding, but no real proxy, resolver, or socket exists; a real proxy must enforce the same pinning or resolve-and-validate at connect.',
    mitigation: 'Default-deny egress through a proxy that validates and pins the destination, blocks link-local/metadata/loopback/RFC1918/unique-local ranges, and re-evaluates redirects.',
  },
  {
    id: 'egress_bypass',
    area: 'network',
    risk: 'Raw sockets, non-HTTP protocols, privileged helpers, host network mode, IPv6-only paths, or an allowlisted host that proxies arbitrary data can bypass a domain allowlist.',
    why_drills_do_not_cover: 'Only simulated HTTP(S)-style host/port/redirect hops are checked; no packets, DNS-over-HTTPS, or side channels are exercised.',
    mitigation: 'Network namespace with no default route except the proxy, block raw sockets and privileged capabilities, allowlist ports/protocols, and deny host-network mode.',
  },
  {
    id: 'metadata_endpoint',
    area: 'network',
    risk: 'Cloud metadata endpoints (169.254.169.254, fd00:ec2::254, provider DNS names) can yield node credentials if reachable via SSRF or a redirect.',
    why_drills_do_not_cover: 'The lab blocks documentation-only addresses in simulation; it does not query any real metadata service.',
    mitigation: 'Disable metadata access or require authenticated IMDSv2-style tokens with hop limits; block link-local/private ranges at the network layer, not only in tool code.',
  },
  {
    id: 'secret_exfiltration',
    area: 'secrets',
    risk: 'Secrets may leak through env vars, prompts, tool arguments, generated artifacts, logs, error messages, side channels, or encoded/encrypted payloads that content scanners miss.',
    why_drills_do_not_cover: 'The lab only scans for explicit synthetic canary substrings in exported text; base64/compression/encryption/steganography are not detected.',
    mitigation: 'Never inject long-lived secrets; broker short-lived least-privilege credentials at execution time; keep secrets out of the sandbox where possible; scan artifacts in the trusted host service and cap/allowlist types.',
  },
  {
    id: 'artifact_scanner_evasion',
    area: 'artifacts',
    risk: 'Content scanning is best-effort; encoded, split, compressed, or novel secrets can pass, and an allowed export destination may itself be unsafe.',
    why_drills_do_not_cover: 'The scanner is substring matching on synthetic markers; no DLP/entropy/format-aware detection is implemented.',
    mitigation: 'Run export/scan outside the sandbox, enforce size/type/path allowlists, store artifacts in quarantine, review high-risk diffs, and treat artifact contents as untrusted.',
  },
  {
    id: 'process_escape_orphans',
    area: 'process',
    risk: 'A process can double-fork or daemonize out of a process group; killing a PID alone leaves grandchildren or other groups alive.',
    why_drills_do_not_cover: 'The simulated process table kills by group; the live test only proves POSIX process-group kill on its own child. Daemonization outside the group or PID namespace is not tested.',
    mitigation: 'Run workloads in a PID namespace/cgroup v2 scope and kill the whole cgroup/VM at teardown, not a single PID; verify no survivors; use pids.max and memory.max.',
  },
  {
    id: 'resource_exhaustion',
    area: 'process',
    risk: 'Memory, PIDs, CPU, disk, file descriptors, or inode exhaustion can degrade the host or other tenants before limits take effect.',
    why_drills_do_not_cover: 'The lab simulates admission and OOM-kill behavior with toy limits; no cgroup, disk quota, or real contention is exercised.',
    mitigation: 'Enforce cgroup v2 memory/pids/cpu/io limits, workspace quotas, and per-run wall-clock deadlines; treat OOM as a cleanup trigger.',
  },
  {
    id: 'sandbox_misconfiguration',
    area: 'host',
    risk: 'A privileged container, host network/PID/IPC, mounted Docker socket, broad capabilities, or a writable host path silently voids the model.',
    why_drills_do_not_cover: 'Configuration auditing of a real runtime is out of scope; the mock applies its policy unconditionally.',
    mitigation: 'Admission policy / pod security standards, no privileged mode, drop all capabilities, no-new-privileges, non-root UID, user namespaces, read-only rootfs, no host mounts/sockets.',
  },
  {
    id: 'audit_and_cleanup',
    area: 'audit',
    risk: 'Denied attempts may go unlogged, destroyed sandboxes may leave orphaned volumes/processes, and trusted host components can be attacked through artifact parsers.',
    why_drills_do_not_cover: 'The mock records denials in memory only; no central audit trail, external cleanup verifier, or artifact parser hardening is implemented.',
    mitigation: 'Emit structured audit events for denials/cleanup, verify teardown from the host, expire volumes/credentials, and parse artifacts in isolated trusted services with limits.',
  },
]);

export const REQUIRED_HOST_CONTROLS = Object.freeze([
  { id: 'non_root_user', area: 'identity', control: 'Run the workload as a non-root UID with user namespaces / UID remapping where supported; drop all Linux capabilities and set no-new-privileges.' },
  { id: 'read_only_rootfs', area: 'filesystem', control: 'Read-only minimal rootfs; only a disposable workspace (and explicitly approved temp/scratch) is writable; no host mounts or runtime sockets.' },
  { id: 'pid_memory_cgroups', area: 'resources', control: 'cgroup v2 memory.max, pids.max, cpu/io limits and a wall-clock deadline; teardown kills the whole cgroup/VM, not one PID.' },
  { id: 'network_namespace', area: 'network', control: 'Per-run network namespace with default-deny egress; only the approved proxy is reachable; block raw sockets and privileged networking capabilities.' },
  { id: 'egress_proxy_pinning', area: 'network', control: 'Proxy allowlists exact hostnames/ports, resolves and validates destination ranges at connect time, pins the validated IP, and re-validates redirects (or refuses redirects).' },
  { id: 'blocked_ranges', area: 'network', control: 'Block loopback, link-local/metadata, RFC1918, CGNAT, unique-local, and IPv4-mapped/legacy IP forms at the network layer as well as in policy.' },
  { id: 'metadata_hardening', area: 'network', control: 'Disable metadata endpoints for untrusted workloads, or require authenticated metadata tokens with hop limits; never rely on tool-level URL checks alone.' },
  { id: 'credential_broker', area: 'secrets', control: 'Inject no long-lived secrets; broker short-lived least-privilege credentials per run/action with audience/scope binding, and revoke them at teardown.' },
  { id: 'artifact_egress_control', area: 'artifacts', control: 'Export only through the trusted host service: allowlist extensions/size, refuse symlinks, scan in quarantine, cap volume, and retain audit evidence.' },
  { id: 'runtime_hardening', area: 'host', control: 'Keep host kernel and container runtime patched; seccomp/default-deny syscall profile; no privileged mode, host network/PID/IPC; consider user-space kernel or microVM isolation for untrusted code.' },
  { id: 'isolation_choice', area: 'host', control: 'Choose isolation strength by threat model: ordinary containers are convenient but share the host kernel; gVisor/user-space kernels or Kata/Firecracker microVMs add a separate kernel boundary at higher startup/compatibility cost; dedicated hosts for the highest risk.' },
  { id: 'audit_cleanup_verification', area: 'audit', control: 'Log every denial and cleanup result to a trusted sink; verify from the host that processes, mounts, volumes, credentials, and network rules are gone after each run.' },
]);

export const CONTAINER_VS_STRONGER_ISOLATION = Object.freeze([
  {
    option: 'ordinary_container',
    boundary: 'namespaces + cgroups + seccomp; shares the host kernel',
    strengths: 'fast startup, familiar tooling, high density, good for trusted or semi-trusted code',
    costs_risks: 'kernel/runtime escape reaches host or neighbors; misconfiguration (privileged, host mounts/sockets) is common',
  },
  {
    option: 'user_space_kernel (e.g., gVisor-style)',
    boundary: 'intercepts syscalls in a user-space kernel; still an extra layer over the host kernel',
    strengths: 'stronger syscall isolation without full VM cost; works on many OCI stacks',
    costs_risks: 'syscall compatibility/performance gaps; attack surface of the user-space kernel and runtime; not a hardware boundary',
  },
  {
    option: 'microVM / lightweight VM (e.g., Kata, Firecracker-style)',
    boundary: 'separate guest kernel via hardware virtualization',
    strengths: 'hardware-enforced separation from host and neighbors; strong fit for untrusted model-generated code',
    costs_risks: 'higher startup/memory overhead, device/virtio surface, operational complexity, snapshot/volume handling; still patch guest and VMM',
  },
  {
    option: 'dedicated host / separate cluster',
    boundary: 'physical/operational separation',
    strengths: 'highest blast-radius reduction; simpler tenant isolation story',
    costs_risks: 'cost and utilization loss; still needs patching, network controls, and credential hygiene',
  },
]);
