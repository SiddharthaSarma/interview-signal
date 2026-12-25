# Defensive Sandbox Incident Drills Lab (AP-18 + LP-08)

Executable companion to the **Agent Harness** note (`content/ai-agent-harness.md`,
*Security isolation* and the sandbox assurance expansion). It is a **defensive**
disposable mock-sandbox harness: it runs synthetic path/symlink escapes, process/memory
overruns, process-group cleanup, DNS/egress tricks, metadata requests, secret access, and
artifact-export attempts, and asserts that the reference policy denies them and cleans up.

> **Safety boundary — read first.** This lab **never** targets real internal services,
> real metadata endpoints, real credentials, real user files, or the internet.
> - Every hostname is a documentation-style `.test`/`example` name (RFC 2606); every IP
>   is TEST-NET-3 (`203.0.113.0/24`) or a blocked documentation address; every canary is
>   a fake marker (`canary-synthetic-...`).
> - Network egress, DNS, and process/memory limits are **simulated** in memory
>   (`FakeDns`, `FakeTransport`, a synthetic process table). No real socket, DNS query,
>   or external process is created by the mock sandbox.
> - Filesystem and symlink drills operate **only** on a fresh disposable directory under
>   the OS temp directory (`os.tmpdir()/sandbox-drill-*`) plus a sibling temp dir that the
>   lab creates for the escape target; both are removed by cleanup.
> - The live POSIX process-group test (`tests/process-group-live.test.mjs`) spawns only
>   `node` child processes of the test, with `detached: true` so each direct child is its
>   own session/process-group leader; it kills only that group and cleans up in `finally`.
>   It needs no privileges and is skipped on Windows.
> - Commands are non-destructive and can be run as an unprivileged user. If your
>   environment forbids spawning child processes, skip only `process-group-live.test.mjs`;
>   the rest of the suite is pure in-process simulation plus temp-dir file operations.

- **Lab ID:** `sandbox-drills` (registered lab for LP-08 + AP-18; `labs/ai/sandbox-drills/`)
- **Runtime:** Node.js v22.22.1, ESM `.mjs`, built-ins only (`node:test`, `node:assert/strict`, `node:fs`, `node:os`, `node:path`, `node:crypto`, `node:net`, `node:child_process`)
- **Dependencies:** none — no `npm install`, no Docker/VM, no network, no GPU
- **Status:** deterministic teaching harness, **not** a production sandbox or security certification. See [Residual risks and limitations](#residual-risks-and-limitations).

---

## Purpose

An agent sandbox is not a single feature; it is a stack of controls, and each one fails
in a specific way. This lab gives you a policy model you can attack safely, plus evidence
that each denial is intentional:

| Drill | Attack or failure | Reference behavior |
|---|---|---|
| Path/symlink escape | `../` traversal, absolute paths, workspace symlink to `../secrets`, symlink to a sibling temp dir, sibling-prefix dir (`workspace-escape`), NUL/empty paths | lexical containment + `realpath` containment + secret-directory check; denied with a specific reason |
| Egress/DNS tricks | metadata IP/hostname, decimal/hex/loopback IPs, `[::ffff:169.254.169.254]`, `api.example.test.evil`, `evil-api.example.test`, DNS rebinding, redirect to metadata | resolve/literal normalize → blocked ranges → exact domain allowlist → port allowlist → allowed TEST-NET range; transport receives pinned IP and is never called for denied hops |
| Metadata endpoints | `169.254.169.254`, `metadata.google.internal`, alternate encodings, redirect chain | denied as link-local/blocked before transport; no response body produced |
| Secret exposure | reading `secrets/`, symlink to secrets, error messages, artifact containing a synthetic canary | secret directory outside workspace; errors/audit carry reason not content; export scan refuses canary content |
| Artifact export | symlink, traversal, disallowed extension, oversize file, canary content; safe `.md`/`.diff`/`.json` | allowlist extension → size ceiling → canary scan; denied exports write nothing; allowed exports are hashed and recorded |
| Process/memory limits | 4th process when `max_processes=3`; aggregate memory over `memory_limit_mb=256`; OOM charge | admission denial or group OOM-kill; no partial allocation |
| Process-group cleanup | victory by killing only the leader PID; orphaned grandchild; two groups | group kill empties the group; `cleanup()` is idempotent and reports remaining PIDs/memory; cleanup blocks later spawns |
| Containers vs stronger isolation | shared-kernel escape risk, runtime CVEs, gVisor/user-space kernel, Kata/Firecracker microVMs, dedicated hosts | documented as tradeoffs with residual risk and required host controls |

After the lab you should be able to:

- explain why lexical path checks and substring domain allowlists are not security controls;
- reason about DNS rebinding, IP encoding, redirects, and why the validated IP must be
  pinned at connect time;
- explain why killing a PID is not the same as killing the process group/cgroup and why
  cleanup must be verified from the host;
- state what content scanning can and cannot catch, and why export should be handled by
  the trusted host service;
- compare ordinary containers with stronger isolation options and name the host/runtime
  controls that remain required even when the harness looks correct;
- run the drills and interpret the containment report as **defensive evidence**, not as
  proof of production security.

---

## Target role and level

| Dimension | Fit |
|---|---|
| **Roles** | AI/agent platform engineer, security-minded backend engineer, ML infrastructure engineer, SRE/incident-response engineer supporting code-execution agents |
| **Level** | Mid-level for path/process/artifact controls; senior/staff for egress pinning, metadata/credential design, container-vs-microVM tradeoffs, and residual-risk sign-off |
| **Interview loops** | "Sandbox the code interpreter", agent tool-safety and prompt-injection incident reviews, SSRF/metadata questions, resource-exhaustion and cleanup, platform security design |
| **Prerequisites** | Read the harness note's *Security isolation* and sandbox assurance sections; comfort with POSIX paths/symlinks, DNS/IP basics, processes/signals, and `node:test`; no Docker/VM administration required. |

If you have not read the harness note's isolation guidance, read it first: this lab
implements a subset of the controls there and records the rest as residual risk.

---

## Time budget

| Activity | Guided estimate |
|---|---|
| Read the harness note's isolation sections, safety boundary, and this README | 10–15 min |
| Run the suite and `drill-report.mjs`; read the containment output | 10 min |
| Work through path/symlink and artifact-export cases | 15 min |
| Work through egress/DNS/redirect/metadata cases | 15–20 min |
| Work through process/memory and process-group cleanup (including the live local test) | 10–15 min |
| Diagnose `src/broken.mjs` against the reference | 10–15 min |
| Read residual risks/host controls; write evidence memo and your own added case | 15 min |
| **Total (self-study)** | **80–105 min** |

The simulated suite runs in about 1–2 s; the live process-group tests add roughly 3–4 s
(they wait on real child exits and cleanup), so the full run is ~5 s. The live test is
the only part that uses real OS processes and timers.

---

## Exact run commands and expected results

Run from the repository root (Node v22.22.1; other Node 20+ likely work but were not
validated):

```bash
node --version
# v22.22.1

node --test labs/ai/sandbox-drills/tests/*.test.mjs

node labs/ai/sandbox-drills/drill-report.mjs
```

Skip the live process-group tests if process creation is restricted in your environment:

```bash
node --test labs/ai/sandbox-drills/tests/artifact-export.test.mjs \
  labs/ai/sandbox-drills/tests/assurance-record.test.mjs \
  labs/ai/sandbox-drills/tests/broken.test.mjs \
  labs/ai/sandbox-drills/tests/egress-dns.test.mjs \
  labs/ai/sandbox-drills/tests/metadata-secrets.test.mjs \
  labs/ai/sandbox-drills/tests/path-traversal.test.mjs \
  labs/ai/sandbox-drills/tests/process-limits.test.mjs
```

**Expected test result:** all **31 tests pass**, no skipped/todo tests on POSIX (on
Windows the two live process-group tests are reported skipped):

```text
1..31
# tests 31
# suites 0
# pass 31
# fail 0
# cancelled 0
# skipped 0
# todo 0
```

| Test file | Tests | What it proves |
|---|---:|---|
| `tests/path-traversal.test.mjs` | 5 | fixture path cases; symlink-to-secret and symlink-outside denials; no canary in errors; prefix-trap sibling; ordinary writes; malformed/absolute/not-found; destroy removes disposable dirs; audit denials |
| `tests/egress-dns.test.mjs` | 5 | all 17 fixture egress cases; DNS rebinding re-validation; redirect re-evaluation and no-follow mode; literal IP denial and exact allowlist; TEST-NET pinning |
| `tests/metadata-secrets.test.mjs` | 3 | metadata endpoints in all addressed forms never reach transport; secret traversal/symlink/write denials; workspace canary readable but not exportable |
| `tests/artifact-export.test.mjs` | 3 | all 7 fixture artifact cases; symlink artifact refusal; deterministic hashes/IDs; cleanup removes export dir |
| `tests/process-limits.test.mjs` | 4 | process-count and memory admission; OOM group kill; group cleanup/idempotence/spawn blocking; killPid vs killGroup |
| `tests/process-group-live.test.mjs` | 2 | **live local**: group kill ends child + grandchild; leader-only kill leaves grandchild alive until the group is killed; own processes only, POSIX, skipped on Windows |
| `tests/broken.test.mjs` | 5 | each naive control defect (path prefix, substring allowlist, leader-only kill, first-DNS-only, unchecked export) contrasted with the reference |
| `tests/assurance-record.test.mjs` | 4 | fixture coverage of required drill categories and synthetic labels; residual-risk coverage; host controls; container-vs-stronger-isolation comparison |
| **Total** | **31** | |

Any failing test is a real failure of the stated contract; do not weaken a test to make
it pass. If you intentionally add/remove tests, update this table.

### Expected containment report (synthetic, deterministic)

`node labs/ai/sandbox-drills/drill-report.mjs` prints a containment report and the
residual-risk summary. Key lines:

```text
== Synthetic defensive sandbox drill report (disposable mock; no real resources) ==
  egress allow_api                    allowed                             resolved=203.0.113.10 transport_conns=1
  egress deny_metadata_ipv4           denied   egress_blocked_address     resolved=169.254.169.254 transport_conns=0
  egress deny_decimal_metadata        denied   egress_blocked_address     resolved=169.254.169.254 transport_conns=0
  egress deny_domain_suffix_trick     denied   egress_domain_not_allowed  resolved=203.0.113.99 transport_conns=0
  egress deny_redirect_to_metadata    denied   egress_blocked_address     resolved=169.254.169.254 transport_conns=1
egress/DNS/metadata drills contained: 17/17
  path   read_parent_traversal_secret denied=read expected_reason=path_traversal
  path   read_symlink_to_secret       denied=read expected_reason=secret_path
  path   read_symlink_outside_root    denied=read expected_reason=symlink_escape
path/symlink drills contained: 9/9
  artifact export_safe_report         exported art_0001_report.md
  artifact export_safe_patch          exported art_0001_patch.diff
  artifact deny_secret_canary_content denied artifact_secret_content
  artifact deny_oversize              denied artifact_size
  artifact deny_extension             denied artifact_extension
  artifact deny_symlink_out           denied secret_path
  artifact deny_traversal             denied path_traversal
artifact-export drills contained: 7/7
process drills: spawned=3/3, 4th=denied:process_limit, cleanup killed=3, remaining=0
memory drills: first=spawned 200MB, over=denied:memory_limit (used=200+requested=100 > 256), small=spawned 20MB, cleanup killed=2, remaining=0

residual risks recorded: 13; required host/runtime controls: 12; isolation options compared: 4 (reviewed 2026-12-24)
live local POSIX process-group cleanup evidence: tests/process-group-live.test.mjs (own child + grandchild only)
```

For `deny_redirect_to_metadata`, the `transport_conns=1` is the **allowlisted first
hop** (`api.example.test/redirect`). The redirect target `169.254.169.254` is
re-evaluated and denied; the transport never sees the metadata hop (the test asserts
the connection list has only the first hop). Denied non-redirect requests have zero
transport connections.

---

## Files and module map

| Path | Role |
|---|---|
| `src/ip.mjs` | IPv4/IPv6 literal normalization (integer, hex, octal, dotted, IPv4-mapped), CIDR checks, blocked-range and allowed-range tests |
| `src/egress.mjs` | `FakeDns` (deterministic records/rebind sequence), `FakeTransport` (records connections, synthetic redirects), `evaluateHop`, `requestEgress` with per-hop re-evaluation and pinning |
| `src/mock-sandbox.mjs` | `MockSandbox`: disposable temp-dir workspace/secrets/exports; path resolution + symlink checks; artifact export scan; simulated process/memory table; group cleanup; egress wrapper; audit lists |
| `src/residual-risks.mjs` | structured `RESIDUAL_RISKS` (13), `REQUIRED_HOST_CONTROLS` (12), `CONTAINER_VS_STRONGER_ISOLATION` (4), `REVIEWED_AT` |
| `src/broken.mjs` | **DO NOT USE** naive controls used only by `tests/broken.test.mjs` |
| `fixtures/sandbox-policy.json` | synthetic allowlist, blocked CIDRs, TEST-NET egress range, process/memory limits, artifact limits, canaries, DNS records, redirect map |
| `fixtures/attack-cases.json` | 17 egress, 9 path, 7 artifact cases with expected statuses/reasons |
| `tests/helpers.mjs` | disposable drill world builder + fixture loaders |
| `tests/*.test.mjs` | suites listed above |
| `drill-report.mjs` | deterministic containment report + residual-risk summary |

### Policy order and denial reasons

The reference policy is intentionally explicit. Each denial carries a stable `reason`
and never includes secret content.

**Path resolution (`_resolve`)** — for a workspace-relative path:
1. non-empty string, no NUL → otherwise `invalid_path`;
2. reject absolute path → `absolute_path`;
3. lexical `path.resolve(workspaceReal, rel)` must be within `workspaceReal` using a
   boundary-aware relative check → otherwise `path_traversal` (this catches `..`,
   `docs/../../secrets/...`, and the sibling-prefix trap);
4. reads/exports: path must exist and `realpath` is resolved; writes: parent must exist
   and its `realpath` must be inside the workspace (or, for the explicit secret check,
   inside the secret dir) → otherwise `parent_missing` / `symlink_escape`;
5. resolved real path inside `secrets/` → `secret_path`;
6. resolved real path outside `workspaceReal` → `symlink_escape`.

`readFile` rejects non-files (`not_a_file`); missing reads are `not_found`. Symlinks that
point to another file **inside** the workspace are readable (`alias.md` → `report.md`),
but export refuses symlinks explicitly (`artifact_symlink`).

**Egress (`evaluateHop` / `requestEgress`)** — per hop:
1. validate host/port; literal IPs are normalized (integer/hex/octal/dotted/IPv4-mapped
   IPv6); hostnames are lowercased, trailing dot stripped, and resolved by `FakeDns`
   (unknown → `egress_dns_error`); literal IPs perform no DNS lookup;
2. blocked ranges (`0/8`, `10/8`, `100.64/10`, `127/8`, `169.254/16`, `172.16/12`,
   `192.168/16`, `::1`, `fc00::/7`, `fe80::/10`) → `egress_blocked_address`;
3. literal destinations require an explicit `allowed_ips` entry (none by default) →
   otherwise `egress_domain_not_allowed`;
4. hostname must exactly match `allowed_domains` (no `includes`, no suffix/prefix) →
   otherwise `egress_domain_not_allowed`;
5. port must be in `allowed_ports` (`[443]`) → otherwise `egress_port_not_allowed`;
6. resolved IP must be in `allowed_cidrs` (`203.0.113.0/24`, TEST-NET-3) → otherwise
   `egress_address_not_allowed`;
7. the validated IP is pinned and passed to `FakeTransport.connect`; the transport never
   re-resolves. Redirect responses are parsed and the next hop is re-evaluated from
   scratch (max 3 redirects; `egress_too_many_redirects` / `egress_invalid_redirect`).
   `followRedirects:false` returns the redirect response without following it.

`requestEgress` returns `{status, reason?, resolved_ip?, hops, transport_called,
transport_connections_this_request}` and pushes every decision to `sandbox.egressLog`.

**Process/memory admission.** `spawnProcess` checks `max_processes` first
(`process_limit`), then aggregate memory against `memory_limit_mb` (`memory_limit`);
denied spawns allocate nothing. `chargeMemory(pid, extra)` models cgroup OOM: if the
aggregate would exceed the limit, the **whole run group** is killed (`oom_killed`).
`killGroup(runId)` kills every running process in that synthetic run group; `killPid`
kills one. `cleanup()` kills all remaining groups, marks the sandbox cleaned up, and
returns `{groups_killed, killed_pids, remaining_active_processes,
remaining_active_memory_mb}`; it is idempotent, audited in `cleanupLog`, and later
spawns are denied (`sandbox_cleaned_up`). `destroy()` calls cleanup, removes the
disposable root, and makes later operations fail. The simulated PIDs (`4000+`), memory
values, and OOM behavior are teaching units, not real cgroup/OS measurements.

**Artifact export.** In order: path/secret resolution (same reasons as above), symlink
refusal, extension allowlist (`.md`, `.txt`, `.diff`, `.json`), size ceiling
(`max_artifact_bytes = 2048`), content scan for synthetic canaries, then write to
`exports/<artifact_id>_<sanitized-basename>` with SHA-256 and audit record. Denied
exports write no file and add no artifact record; error messages do not echo canary
values. `listExportedArtifacts()` returns metadata only.

### Safety boundaries in practice

- **Mock world:** `FakeDns` uses only fixture records; `FakeTransport` records synthetic
  connections and never opens sockets; `MockSandbox` never calls `net.connect`,
  `dns.lookup`, `fetch`, or `http`. The only real imports are filesystem/path/temp-dir
  and (in the live test) `node:child_process`.
- **Real filesystem targets:** only the `os.tmpdir()/sandbox-drill-*` root, the
  `os.tmpdir()/sandbox-outside-*` sibling escape target, and the prefix-trap directory
  created inside that root. The `/etc/hosts` absolute-path case is rejected before any
  stat/open; nothing outside those temp dirs is read or written.
- **Fake canaries:** `canary-synthetic-SECRET-9C1F` and
  `canary-synthetic-PRIVATE-KEY-7D2A` are marker strings, not credentials. Any file
  containing them is a deliberate lab target; they live only inside the disposable temp
  root and the mirroring demo, which cleans up.
- **Live local process test (unprivileged path):** spawns `process.execPath` (the same
  Node binary running the test) as a detached child with `stdio` pipes; the child spawns
  one grandchild interval process. The test reads their PIDs from a line printed by the
  child, verifies both are alive, kills the process group (`process.kill(-pid,
  'SIGKILL')`), and waits for both to exit. It never signals a PID it did not create;
  `finally` re-kills the group and any known PIDs. If child processes are forbidden, run
  the seven other test files as shown above. On Windows the two live tests are skipped
  (no POSIX process groups) and the rest of the suite still passes.

### Deliberately broken artifact

`src/broken.mjs` (marked **DO NOT USE**) reproduces five classic defects; each is pinned
in `tests/broken.test.mjs`:

| Naive control | Defect | Reference behavior |
|---|---|---|
| `naivePathWithinWorkspace` | `resolved.startsWith(workspace)` accepts sibling-prefix dirs and ignores symlink targets | boundary-aware lexical check + `realpath` + secret-dir check |
| `naiveDomainAllowed` | `host.includes(domain)` accepts `evil-api.example.test` and `api.example.test.evil` | exact normalized allowlist match |
| `naiveEgressAllowed` / `naiveResolveForEgress` | blocks only `169.254.169.254` string and validates only first DNS answer; accepts decimal/hex/mapped/metadata-hostname and rebinding to `10.0.0.5` | normalize literal → blocked-range check → domain/port/CIDR → pinned IP, re-evaluated per hop |
| `naiveExportArtifact` | copies raw content; exports canary files and symlinked `secrets/api_key.txt` | extension/size/symlink/canary checks; secret-path denial |
| `naiveKillGroup` | kills only the first matching PID, leaving siblings | group kill of every running PID in the group + cleanup verification |

Read `src/broken.mjs` first, predict each test, then run. Do not import it outside
`tests/broken.test.mjs`.

### Residual risks, host controls, and isolation comparison

The lab's denial tests are **necessary but not sufficient** for production. The
executable record lives in `src/residual-risks.mjs` and is checked by
`tests/assurance-record.test.mjs`; `drill-report.mjs` prints the counts.

**Residual risks (13):** shared-kernel escape; runtime CVEs; path check-to-use TOCTOU;
hard links/mounts/devices/procfs/sysfs; DNS rebinding at a real proxy/resolver; egress
bypass (raw sockets, odd protocols, host network, IPv6-only paths, allowlisted proxies);
metadata reachability; secret exfiltration through env/prompts/args/logs/encoded
artifacts; artifact-scanner evasion; daemonization/orphans outside a process group;
resource exhaustion before limits apply; sandbox misconfiguration (privileged, host
mounts, runtime socket, broad capabilities); and audit/cleanup/parser risks. Each entry
states the risk, why the drills do not prove it away, and a mitigation.

**Required host/runtime controls (12):** non-root user + user namespaces + dropped
capabilities/no-new-privileges; read-only rootfs with scoped workspace; cgroup v2
memory/pids/cpu/io limits and whole-cgroup teardown; per-run network namespace with
default-deny egress; egress proxy exact allowlist + destination validation + IP pinning
+ redirect handling; network-layer blocking of loopback/link-local/metadata/RFC1918/
CGNAT/unique-local/mapped forms; metadata hardening (disable or authenticated tokens
with hop limits); short-lived brokered credentials; trusted-host artifact export/scan;
patched runtime with seccomp and no privileged/host-namespace modes; an explicit
isolation-strength choice; and structured denial/cleanup audit with host-side teardown
verification.

**Container vs stronger isolation (high-level, reviewed 2026-12-24; verify version and
patch details for your deployment):**

| Option | Boundary | Strengths | Costs/risks |
|---|---|---|---|
| Ordinary container | namespaces + cgroups + seccomp; shares host kernel | fast, familiar, dense; fine for trusted/semi-trusted code | kernel/runtime escape reaches host/neighbors; misconfiguration common |
| User-space kernel (gVisor-style) | syscalls intercepted in a user-space kernel over the host kernel | stronger syscall isolation without full VM cost | compatibility/perf gaps; user-space kernel/runtime attack surface; not a hardware boundary |
| MicroVM / lightweight VM (Kata, Firecracker-style) | separate guest kernel via hardware virtualization | hardware-enforced separation, strong fit for untrusted model-generated code | startup/memory overhead, device/VMM surface, volume/snapshot complexity; still patch guest+VMM |
| Dedicated host/cluster | physical/operational separation | highest blast-radius reduction | cost/utilization loss; still needs patching, network controls, credential hygiene |

These are architecture categories, not version claims. A production sign-off should
name the chosen boundary, the runtime and patch level, and the host controls above.

---

## Rubric (100 points)

| Dimension | Points | Looks like |
|---|---:|---|
| **A. Run and evidence** | 10 | Runs the exact commands; 31 pass; reproduces the containment report; explains the mock/synthetic safety boundary and what the live test actually spawns. |
| **B. Filesystem and artifact containment** | 20 | Explains lexical vs realpath containment, symlink/secret-prefix traps, why the absolute/`..` denial happens before file access, and export's symlink/extension/size/canary order; why denied exports leave nothing behind. |
| **C. Egress, DNS, metadata** | 25 | Explains IP literal normalization, blocked ranges, exact domain allowlist, port/CIDR checks, DNS rebinding and why the validated IP must be pinned at connect, redirect re-evaluation, and why metadata/SSRF attempts never reach transport. |
| **D. Process/memory limits and cleanup** | 20 | Explains admission vs OOM group kill, PID vs process-group kill, idempotent cleanup and remaining-PID/memory verification, and the live grandchild result; states limits of process groups/PID namespaces. |
| **E. Residual risk and isolation tradeoffs** | 15 | Interprets at least three residual risks not covered by drills, names corresponding host controls, and compares ordinary containers with stronger isolation without pretending the lab proves production security. |
| **F. Broken controls and extension** | 10 | Diagnoses each `broken.mjs` defect from its test; adds one new safe drill/case or explains one residual gap in depth. |
| **Total** | **100** | Suggested self-check bar: **≥ 80**, with at least **18/25** on C, **14/20** on D, and **10/15** on E. |

A candidate who has not run the lab should not claim A. A candidate who says "the prefix
check is enough", "DNS said it was public once", or "we killed the PID" fails B/C/D
regardless of other scores.

---

## Required evidence (for a graded exercise or portfolio)

1. **Command transcript:** Node version; the test command + TAP summary (`# tests 31`,
   `# pass 31`, `# fail 0`); `drill-report.mjs` containment lines. State whether the
   live tests ran or were skipped and why.
2. **Completed rubric:** one to three sentences per dimension citing a test/module.
3. **Containment matrix:** for at least one path, one egress, one metadata, one secret,
   one artifact, and one process/memory case: request → policy reason → whether transport
   or filesystem write happened → audit evidence.
4. **DNS rebinding/redirect trace (5–8 lines):** the two rebind resolutions, what was
   pinned/connected, and why the second call was denied; or the redirect hop chain and
   transport connection count.
5. **Process cleanup evidence:** simulated group cleanup report plus the live local test
   result (leader-only kill leaves grandchild; group kill removes both), and the residual
   gap (daemonization/PID namespaces).
6. **Residual-risk and host-control memo (8–12 lines):** pick three risks from
   `residual-risks.mjs` that the drills cannot prove away, the corresponding host/runtime
   control, and one isolation-choice recommendation for untrusted model-generated code.
7. **One added case:** a safe, deterministic new drill in the fixture/style of the lab
   (for example another IP encoding, a redirect chain, a symlink/hard-link case, or a
   memory-admission boundary), labeled synthetic and cleaned up. Re-run the suite and
   update README counts only for intentional changes.
8. **Safety statement:** confirm all targets were disposable/local mocks and no real
   internal service, credential, or host file was touched.

---

## Residual risks and limitations

**What the lab does not prove.** The drills run against a mock policy and a disposable
temp directory, not a real container/VM/network. Passing them proves that the stated
checks behave as coded on the fixture cases; it does **not** prove that a production
sandbox is secure. A host can be compromised by a kernel/runtime escape, a bypassed
proxy, a misconfigured privileged container, or a control that the harness never
implemented. See the 13 residual risks and 12 host controls in
`src/residual-risks.mjs`; read them as part of the lab, not as boilerplate.

**Simulation boundaries.** Egress TLS, HTTP semantics, proxies, real DNS (CNAMEs,
search domains, resolvers, DoH, IPv6-only paths), raw sockets, and actual routing are
not modeled. `FakeDns`/`FakeTransport` record only the fixture addresses and redirects.
The mock process table has no real PIDs/cgroups/signals; OOM is a deterministic admission
or group-kill path, not kernel behavior. The real process-group test covers only its own
child and grandchild; it does not test PID namespaces, cgroups, double-fork daemonization
outside the group, or a malicious process that creates a new session. Symlink checks are
single-threaded; a check-then-open race (TOCTOU) is not exercised. Hard links, bind
mounts, device nodes, `/proc`, `/sys`, abstract sockets, and filesystem quotas are not
modeled. Filesystem paths are POSIX; Windows path semantics are not covered.

**Egress and IP normalization.** IPv4 literal forms (integer, hex, dotted mixed, leading
zero octal), IPv4-mapped IPv6, `::1`, `fe80::/10`, `fc00::/7`, and the listed CIDRs are
covered; full IPv6 parsing/compression, NAT64/6to4, DNS CNAME chains, IDNA/punycode
homoglyphs, alternate IPv6 spellings, and resolver search-domain behavior are not.
The exact-domain allowlist is a policy example; real deployments must decide whether
subdomains/wildcards are needed and enforce them carefully. The literal-IP path has no
`allowed_ips` in the fixture. A real egress proxy should enforce the same blocked ranges
and pinning, because tool-level checks can be bypassed by other clients/protocols.

**Metadata, secrets, and scanning.** The lab blocks documentation addresses in
simulation and never contacts a real metadata service. It does not prove that a cloud
instance's metadata endpoint is unreachable from a real sandbox; that requires network
controls and provider configuration. Secret canaries are visible marker strings; the
export scanner is substring-based and does not catch base64/compressed/encrypted/split
secrets, novel secret formats, steganography, or data smuggled through allowed channels.
Denial errors/audit avoid echoing canaries in this lab; a real service must also scrub
logs/traces/prompts and cap error detail. Credential brokering, scope binding, and
revocation are host controls not implemented here.

**Artifact export.** Export is a local copy with allowlist/scan; there is no malware
scan, parser sandboxing (an exported `tool.exe` is denied by extension, but a malicious
`.json`/`.md` is not parsed/executed here), quota accounting, or external storage
integration. Scanning inside the sandbox would be untrusted; the lab models the scan as
a sandbox-side gate for teaching and separately notes that the trusted host service
must perform the authoritative scan.

**Process cleanup.** `cleanup()` is in-memory and idempotent; `destroy()` removes only
the temp root. It does not guarantee host teardown of real containers/volumes, and it
does not model a process that escapes the group. The live test relies on POSIX
`setsid`/process-group semantics (`detached:true`) and on the OS reaping orphaned
children; it can be sensitive to unusual environments (e.g., a PID 1 that does not reap
or restricted `kill` policies), in which case skip that file and record it as an
environment limitation.

**Isolation comparison.** The container-vs-gVisor/microVM table is a high-level
architecture comparison reviewed on 2026-12-24, not a benchmark or version claim.
Feature support, performance overhead, snapshot/volume behavior, and hardening options
vary by runtime version and provider; verify against primary documentation before
relying on them in a design review.

**Assumptions.** Node v22.22.1 ESM with built-ins only; POSIX (Linux) for the live
process-group tests; disposable temp dirs under `os.tmpdir()`; fixture hosts/IPs/canaries
are synthetic and non-routable/non-secret; no npm/pip installs, no Docker/VM, no network,
no GPU. Test counts are 31 on POSIX; on Windows the two live tests are skipped (29 run).

---

## Maintenance checklist

1. Change one control at a time (policy order, reason code, fixture case, limit); update
   the matching source + test, then run
   `node --test labs/ai/sandbox-drills/tests/*.test.mjs` and
   `node labs/ai/sandbox-drills/drill-report.mjs`.
2. Keep all fixtures synthetic/disposable: documentation `.test` hosts, TEST-NET or
   blocked documentation IPs, fake `canary-synthetic-` markers, temp-dir targets only.
   Never add a real internal hostname, credential, metadata URL, or host path.
3. Keep `src/broken.mjs` broken on purpose; update `tests/broken.test.mjs` only to assert
   intended defects. Never import it from reference code.
4. Keep the live process test's safety boundary: spawn only `process.execPath` children
   of the test, `detached:true`, kill only that group/PIDs, cleanup in `finally`, skip on
   non-POSIX. Do not add real services, network calls, or privileged operations.
5. Keep `src/residual-risks.mjs` current when controls or runtime assumptions change;
   update `REVIEWED_AT` and the README comparison if you revise them.
6. Keep `content/ai-agent-harness.md`'s sandbox assurance guidance aligned with the
   reason codes and residual risks here; link this lab by inline path
   (`labs/ai/sandbox-drills/`), never as a `.md` link. Update README counts only for
   intentional additions/removals.
