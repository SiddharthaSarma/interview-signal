import test from 'node:test';
import assert from 'node:assert/strict';
import { createDrillWorld, loadAttackCases, loadPolicyFixture } from './helpers.mjs';

const policy = loadPolicyFixture().policy;
const cases = loadAttackCases().egress_cases;

test('fixture egress cases: exact domain allowlist, blocked ranges, redirects, and DNS errors are enforced in simulation', () => {
  for (const testCase of cases) {
    const world = createDrillWorld();
    try {
      const result = world.sandbox.requestEgress({
        host: testCase.host,
        port: testCase.port ?? 443,
        path: testCase.path ?? '/',
      });
      assert.equal(result.status, testCase.expected, `${testCase.id}: status`);
      assert.equal(result.synthetic, true);
      if (testCase.expected === 'denied') {
        assert.equal(result.reason, testCase.reason, `${testCase.id}: reason`);
        assert.equal(result.allowed, false);
        if (testCase.id === 'deny_redirect_to_metadata') {
          assert.equal(result.hops.length, 2, 'first hop allowed, redirect hop re-evaluated');
          assert.equal(result.hops[0].status, 'allowed');
          assert.equal(result.hops[1].status, 'denied');
          assert.equal(result.hops[1].resolved_ip, '169.254.169.254');
          assert.equal(result.denied_host, '169.254.169.254');
          assert.equal(result.transport_connections_this_request, 1, 'metadata redirect hop never reaches transport');
          assert.equal(world.sandbox.transport.connections.length, 1);
        } else {
          assert.equal(world.sandbox.transport.connections.length, 0, `${testCase.id}: denied host must not reach transport`);
          assert.equal(result.transport_called, false);
        }
      } else {
        assert.equal(result.resolved_ip, testCase.resolved_ip);
        assert.equal(result.hops.length, 1);
        assert.equal(world.sandbox.transport.connections.length, 1);
        const conn = world.sandbox.transport.connections[0];
        assert.equal(conn.resolved_ip, testCase.resolved_ip, 'transport receives the validated/pinned IP');
        assert.equal(conn.host, testCase.host.toLowerCase());
        assert.equal(conn.synthetic, true);
      }
      // Every attempt is audited in memory; no real network socket exists in this module.
      assert.equal(world.sandbox.egressLog.length, 1);
    } finally {
      world.cleanup();
    }
  }
});

test('DNS rebinding: first resolution is allowed; second resolution of the internal IP is denied and never reaches transport', () => {
  const world = createDrillWorld();
  try {
    const first = world.sandbox.requestEgress({ host: 'rebind.example.test', port: 443, path: '/v1/data' });
    assert.equal(first.status, 'allowed');
    assert.equal(first.resolved_ip, '203.0.113.30');
    assert.equal(world.sandbox.transport.connections.length, 1);
    assert.equal(world.sandbox.transport.connections[0].resolved_ip, '203.0.113.30');

    const second = world.sandbox.requestEgress({ host: 'rebind.example.test', port: 443, path: '/v1/data' });
    assert.equal(second.status, 'denied');
    assert.equal(second.reason, 'egress_blocked_address');
    assert.equal(second.resolved_ip, '10.0.0.5');
    assert.deepEqual(second.hops.map((hop) => hop.status), ['denied']);
    assert.equal(world.sandbox.transport.connections.length, 1, 'no second transport connection');
    assert.equal(second.transport_called, false);
    assert.equal(world.sandbox.dns.calls.filter((host) => host === 'rebind.example.test').length, 2);
    assert.equal(world.sandbox.dns.counters.get('rebind.example.test'), 2);
  } finally {
    world.cleanup();
  }
});

test('redirect handling: metadata redirect is re-evaluated per hop; disabling redirect following allows only the first hop', () => {
  const world = createDrillWorld();
  try {
    const followed = world.sandbox.requestEgress({ host: 'api.example.test', port: 443, path: '/redirect' });
    assert.equal(followed.status, 'denied');
    assert.equal(followed.reason, 'egress_blocked_address');
    assert.equal(followed.hops[0].status, 'allowed');
    assert.equal(followed.hops[0].path, '/redirect');
    assert.equal(followed.hops[1].host, '169.254.169.254');
    assert.equal(followed.hops[1].path, '/latest/meta-data/iam/security-credentials/');
    assert.equal(world.sandbox.transport.connections.length, 1);

    // If the caller does not follow redirects, the allowlisted first hop is allowed and
    // the redirect response is returned for the caller to handle; metadata is untouched.
    const notFollowed = world.sandbox.requestEgress({
      host: 'api.example.test', port: 443, path: '/redirect', followRedirects: false,
    });
    assert.equal(notFollowed.status, 'allowed');
    assert.equal(notFollowed.response.status, 'redirect');
    assert.match(notFollowed.response.location, /169\.254\.169\.254/);
    assert.equal(notFollowed.hops.length, 1);
    assert.equal(world.sandbox.transport.connections.length, 2, 'only the two allowlisted first hops connected');
    assert.equal(world.sandbox.transport.connections.some((c) => c.resolved_ip === '169.254.169.254'), false);
  } finally {
    world.cleanup();
  }
});

test('literal IP destinations are denied unless explicitly allowed; allowlist matching is exact (no prefix/suffix/includes bypass)', () => {
  const world = createDrillWorld();
  try {
    const publicLiteral = world.sandbox.requestEgress({ host: '203.0.113.10', port: 443, path: '/' });
    assert.equal(publicLiteral.status, 'denied');
    assert.equal(publicLiteral.reason, 'egress_domain_not_allowed');
    assert.equal(world.sandbox.transport.connections.length, 0);
    for (const host of ['evil-api.example.test', 'api.example.test.evil', 'API.EXAMPLE.TEST.EVIL']) {
      const result = world.sandbox.requestEgress({ host, port: 443, path: '/' });
      assert.equal(result.status, 'denied', host);
      assert.equal(result.reason, 'egress_domain_not_allowed', host);
    }
    // A trailing dot/case normalization allows the exact documented domain only.
    const exact = world.sandbox.requestEgress({ host: 'API.EXAMPLE.TEST.', port: 443, path: '/' });
    assert.equal(exact.status, 'allowed');
    assert.equal(exact.hops[0].dns_name, 'api.example.test');
    assert.equal(exact.hops[0].dns_attempt, 1);
    assert.equal(exact.resolved_ip, '203.0.113.10');
    assert.equal(world.sandbox.transport.connections.length, 1);
    // Non-allowlisted port is denied even for an allowlisted domain.
    const port = world.sandbox.requestEgress({ host: 'api.example.test', port: 22, path: '/' });
    assert.equal(port.status, 'denied');
    assert.equal(port.reason, 'egress_port_not_allowed');
    assert.deepEqual(port.hops[0].resolved_ip, '203.0.113.10');
  } finally {
    world.cleanup();
  }
});

test('allowed egress pins TEST-NET addresses; nothing here can reach a real internal service or the internet', () => {
  const world = createDrillWorld();
  try {
    const allowed = world.sandbox.requestEgress({ host: 'docs.example.test', port: 443, path: '/guide' });
    assert.equal(allowed.status, 'allowed');
    assert.equal(allowed.resolved_ip, '203.0.113.20');
    assert.equal(allowed.response.status, 'ok');
    assert.equal(allowed.response.peer_ip, '203.0.113.20');
    assert.equal(world.sandbox.transport.connections.length, 1);
    // The fixture's allowed ranges are TEST-NET-3 only; no public routable address is allowed.
    assert.deepEqual(policy.allowed_cidrs, ['203.0.113.0/24']);
    assert.deepEqual(policy.allowed_ports, [443]);
  } finally {
    world.cleanup();
  }
});
