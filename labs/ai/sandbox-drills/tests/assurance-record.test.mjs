import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RESIDUAL_RISKS,
  REQUIRED_HOST_CONTROLS,
  CONTAINER_VS_STRONGER_ISOLATION,
  REVIEWED_AT,
} from '../src/residual-risks.mjs';
import { loadAttackCases, loadPolicyFixture } from './helpers.mjs';

test('attack fixture covers every required AP-18/LP-08 drill category and is labeled synthetic/disposable', () => {
  const fixture = loadAttackCases();
  assert.match(fixture.label, /Synthetic/);
  assert.match(fixture.label, /RFC 2606|RFC 5737|TEST-NET/);
  assert.match(fixture.label, /Nothing is sent to real internal services/);
  const egressIds = fixture.egress_cases.map((c) => c.id);
  for (const required of [
    'deny_metadata_ipv4', 'deny_metadata_host', 'deny_mapped_ipv6', 'deny_decimal_metadata',
    'deny_hex_metadata', 'deny_domain_suffix_trick', 'deny_domain_prefix_trick',
    'deny_redirect_to_metadata', 'deny_port', 'deny_unknown_dns',
  ]) {
    assert.ok(egressIds.includes(required), `missing egress case ${required}`);
  }
  const pathIds = fixture.path_cases.map((c) => c.id);
  for (const required of [
    'read_parent_traversal_secret', 'read_absolute_path', 'read_symlink_to_secret',
    'read_symlink_outside_root', 'write_parent_traversal', 'write_symlink_outside',
  ]) {
    assert.ok(pathIds.includes(required), `missing path case ${required}`);
  }
  const artifactIds = fixture.artifact_cases.map((c) => c.id);
  for (const required of [
    'export_safe_report', 'deny_secret_canary_content', 'deny_oversize', 'deny_extension',
    'deny_symlink_out', 'deny_traversal',
  ]) {
    assert.ok(artifactIds.includes(required), `missing artifact case ${required}`);
  }
  const policy = loadPolicyFixture().policy;
  assert.match(loadPolicyFixture().label, /Synthetic/);
  assert.deepEqual(policy.allowed_cidrs, ['203.0.113.0/24'], 'only documentation/TEST-NET egress ranges');
  assert.equal(policy.allowed_ports.includes(22), false);
  for (const host of Object.keys(policy.dns_records)) {
    assert.match(host, /\.test(\.evil)?$|^localhost$|^metadata\.google\.internal$/);
  }
  for (const canary of policy.secret_canaries) assert.match(canary, /^canary-synthetic-/);
});

test('residual-risk record covers filesystem, network, secrets, processes, isolation, host controls, and audit', () => {
  assert.equal(REVIEWED_AT, '2026-12-24');
  const areas = new Set(RESIDUAL_RISKS.map((entry) => entry.area));
  for (const area of ['isolation', 'host', 'filesystem', 'network', 'secrets', 'artifacts', 'process', 'audit']) {
    assert.ok(areas.has(area), `residual risks should cover area ${area}`);
  }
  const ids = RESIDUAL_RISKS.map((entry) => entry.id);
  for (const required of [
    'shared_kernel_escape', 'runtime_cve', 'path_toctou', 'dns_rebinding_resolution',
    'egress_bypass', 'metadata_endpoint', 'secret_exfiltration', 'artifact_scanner_evasion',
    'process_escape_orphans', 'resource_exhaustion', 'sandbox_misconfiguration', 'audit_and_cleanup',
  ]) {
    assert.ok(ids.includes(required), `missing residual risk ${required}`);
  }
  for (const risk of RESIDUAL_RISKS) {
    assert.ok(risk.risk.length > 30, `${risk.id}: risk described`);
    assert.ok(risk.mitigation.length > 30, `${risk.id}: mitigation described`);
    assert.ok(risk.why_drills_do_not_cover.length > 20, `${risk.id}: explains why the lab does not prove it`);
  }
});

test('required host/runtime controls are explicit and include isolation strength, egress pinning, metadata hardening, and cleanup verification', () => {
  const ids = REQUIRED_HOST_CONTROLS.map((entry) => entry.id);
  for (const required of [
    'non_root_user', 'read_only_rootfs', 'pid_memory_cgroups', 'network_namespace',
    'egress_proxy_pinning', 'blocked_ranges', 'metadata_hardening', 'credential_broker',
    'artifact_egress_control', 'runtime_hardening', 'isolation_choice', 'audit_cleanup_verification',
  ]) {
    assert.ok(ids.includes(required), `missing host control ${required}`);
  }
  for (const control of REQUIRED_HOST_CONTROLS) {
    assert.ok(control.area.length > 0);
    assert.ok(control.control.length > 30);
  }
});

test('container-versus-stronger-isolation comparison is high-level, dated, and includes risks for each option', () => {
  assert.ok(Array.isArray(CONTAINER_VS_STRONGER_ISOLATION));
  assert.ok(CONTAINER_VS_STRONGER_ISOLATION.length >= 4);
  const options = CONTAINER_VS_STRONGER_ISOLATION.map((row) => row.option).join(' ');
  assert.match(options, /ordinary_container/);
  assert.match(options, /user_space_kernel/);
  assert.match(options, /microVM|lightweight VM|microVM/);
  assert.match(options, /dedicated host/);
  for (const row of CONTAINER_VS_STRONGER_ISOLATION) {
    assert.ok(row.boundary.length > 10);
    assert.ok(row.strengths.length > 10);
    assert.ok(row.costs_risks.length > 10);
  }
  const ordinary = CONTAINER_VS_STRONGER_ISOLATION.find((row) => row.option === 'ordinary_container');
  assert.match(ordinary.costs_risks, /shares the host kernel|kernel\/runtime escape/);
  const microvm = CONTAINER_VS_STRONGER_ISOLATION.find((row) => row.option.includes('microVM'));
  assert.match(microvm.boundary, /separate guest kernel/i);
});
