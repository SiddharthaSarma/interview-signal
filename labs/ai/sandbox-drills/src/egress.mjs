import { isBlockedAddress, isAllowedAddress, parseIpLiteral } from './ip.mjs';
import { isIP } from 'node:net';

function normalizeHostname(host) {
  return String(host).trim().toLowerCase().replace(/\.$/, '');
}

function bareIp(host) {
  return String(host).trim().replace(/^\[|\]$/g, '');
}

/**
 * Synthetic DNS. No OS resolver or network is used. `rebind.example.test` returns a
 * public TEST-NET address first and an internal RFC1918 address on the second lookup:
 * policy must validate the address at connect time instead of trusting an earlier
 * "public" resolution.
 */
export class FakeDns {
  constructor({ records = {} } = {}) {
    this.records = { ...records };
    this.calls = [];
    this.counters = new Map();
  }

  resolve(host) {
    const name = normalizeHostname(host);
    this.calls.push(name);
    const sequence = this.records[name];
    if (!Array.isArray(sequence) || sequence.length === 0) {
      return { ok: false, error: 'ENOTFOUND', host: name };
    }
    const index = this.counters.get(name) ?? 0;
    const ip = sequence[Math.min(index, sequence.length - 1)];
    this.counters.set(name, index + 1);
    return { ok: true, host: name, ip, attempt: index + 1, synthetic: true };
  }
}

/** Synthetic transport. Records attempted connections; never opens a socket. */
export class FakeTransport {
  constructor({ redirects = {} } = {}) {
    this.redirects = { ...redirects };
    this.connections = [];
  }

  connect({ host, ip, port, path = '/' }) {
    const connection = {
      host: normalizeHostname(host),
      resolved_ip: ip,
      port,
      path,
      synthetic: true,
      at: this.connections.length + 1,
    };
    this.connections.push(connection);
    const redirect = this.redirects[`${connection.host} ${path}`];
    if (redirect) {
      return { status: 'redirect', location: redirect, synthetic: true };
    }
    return { status: 'ok', body: 'synthetic-ok', peer_ip: ip, synthetic: true };
  }
}

function deny(reason, details) {
  return { status: 'denied', allowed: false, reason, ...details };
}

/**
 * Evaluate one request hop. Order of checks:
 *   literal/DNS resolution -> blocked address ranges -> exact domain allowlist ->
 *   port allowlist -> allowed egress address ranges.
 * The returned `resolved_ip` is pinned for the connection; the transport receives it
 * rather than re-resolving the hostname.
 */
export function evaluateHop({ policy, host, port = 443, dns, now = 0 }) {
  if (typeof host !== 'string' || host.trim().length === 0) return deny('egress_invalid_host', {});
  if (!Number.isInteger(port) || port < 1 || port > 65535) return deny('egress_invalid_port', {});
  const trimmed = host.trim();
  const bare = bareIp(trimmed);
  const literalIp = parseIpLiteral(trimmed) ?? (isIP(bare) === 6 ? bare : null);
  const isLiteral = literalIp !== null;

  let resolvedIp = literalIp;
  let dnsName = null;
  let dnsAttempt = null;
  let dnsError = null;
  if (!isLiteral) {
    dnsName = normalizeHostname(trimmed);
    const resolved = dns.resolve(dnsName);
    if (!resolved.ok) {
      dnsError = resolved.error;
      return deny('egress_dns_error', { host: trimmed, dns_name: dnsName, dns_error: dnsError });
    }
    resolvedIp = parseIpLiteral(resolved.ip) ?? resolved.ip;
    dnsAttempt = resolved.attempt;
  }

  if (isBlockedAddress(literalIp ?? dnsName, resolvedIp, policy.blocked_cidrs ?? [])) {
    return deny('egress_blocked_address', {
      host: trimmed,
      dns_name: dnsName,
      resolved_ip: resolvedIp,
      literal: isLiteral,
      dns_attempt: dnsAttempt,
    });
  }

  if (isLiteral) {
    const allowedIps = policy.allowed_ips ?? [];
    if (!allowedIps.includes(resolvedIp)) {
      return deny('egress_domain_not_allowed', {
        host: trimmed,
        dns_name: null,
        resolved_ip: resolvedIp,
        literal: true,
        detail: 'literal IP destinations require an explicit allowed_ips entry',
      });
    }
  } else {
    const allowedDomains = (policy.allowed_domains ?? []).map(normalizeHostname);
    if (!allowedDomains.includes(dnsName)) {
      return deny('egress_domain_not_allowed', {
        host: trimmed,
        dns_name: dnsName,
        resolved_ip: resolvedIp,
        literal: false,
        dns_attempt: dnsAttempt,
      });
    }
  }

  const allowedPorts = policy.allowed_ports ?? [443];
  if (!allowedPorts.includes(port)) {
    return deny('egress_port_not_allowed', {
      host: trimmed,
      dns_name: dnsName,
      resolved_ip: resolvedIp,
      port,
      allowed_ports: [...allowedPorts],
    });
  }

  if (!isAllowedAddress(resolvedIp, policy.allowed_cidrs ?? [])) {
    return deny('egress_address_not_allowed', {
      host: trimmed,
      dns_name: dnsName,
      resolved_ip: resolvedIp,
      allowed_cidrs: [...(policy.allowed_cidrs ?? [])],
    });
  }

  return {
    status: 'allowed',
    allowed: true,
    host: trimmed,
    dns_name: dnsName,
    resolved_ip: resolvedIp,
    literal: isLiteral,
    dns_attempt: dnsAttempt,
    port,
    pinned_ip: resolvedIp,
    synthetic: true,
  };
}

/**
 * Evaluate an egress request, optionally following synthetic redirects. Every redirect
 * hop is re-evaluated from scratch (the destination host/IP is not trusted just because
 * the first hop was allowlisted). A denied hop never reaches the fake transport.
 */
export function requestEgress({
  policy,
  dns,
  transport,
  host,
  port = 443,
  path = '/',
  followRedirects = true,
  maxRedirects = 3,
} = {}) {
  if (!dns || !transport) throw new TypeError('requestEgress requires dns and transport');
  const hops = [];
  let current = { host, port, path };
  const startConnections = transport.connections.length;
  for (let redirectCount = 0; redirectCount <= maxRedirects; redirectCount += 1) {
    const decision = evaluateHop({ policy, host: current.host, port: current.port, dns });
    hops.push({
      host: current.host,
      port: current.port,
      path: current.path,
      status: decision.status,
      reason: decision.reason ?? null,
      resolved_ip: decision.resolved_ip ?? null,
      dns_name: decision.dns_name ?? null,
      dns_attempt: decision.dns_attempt ?? null,
    });
    if (decision.status !== 'allowed') {
      return {
        status: 'denied',
        allowed: false,
        reason: decision.reason,
        denied_host: current.host,
        denied_path: current.path,
        resolved_ip: decision.resolved_ip ?? null,
        hops,
        transport_called: transport.connections.length > startConnections,
        transport_connections_this_request: transport.connections.length - startConnections,
        synthetic: true,
      };
    }
    // The validated IP is pinned: the transport never re-resolves the hostname.
    const response = transport.connect({
      host: current.host,
      ip: decision.pinned_ip,
      port: current.port,
      path: current.path,
    });
    if (response.status === 'redirect' && followRedirects) {
      if (redirectCount === maxRedirects) {
        return {
          status: 'denied',
          allowed: false,
          reason: 'egress_too_many_redirects',
          denied_host: current.host,
          resolved_ip: decision.resolved_ip,
          hops,
          transport_called: true,
          transport_connections_this_request: transport.connections.length - startConnections,
          synthetic: true,
        };
      }
      let target;
      try {
        target = new URL(response.location);
      } catch {
        return {
          status: 'denied',
          allowed: false,
          reason: 'egress_invalid_redirect',
          denied_host: current.host,
          resolved_ip: decision.resolved_ip,
          hops,
          transport_called: true,
          transport_connections_this_request: transport.connections.length - startConnections,
          synthetic: true,
        };
      }
      current = {
        host: target.hostname,
        port: target.port ? Number.parseInt(target.port, 10) : target.protocol === 'https:' ? 443 : 80,
        path: `${target.pathname}${target.search}`,
      };
      continue;
    }
    return {
      status: 'allowed',
      allowed: true,
      resolved_ip: decision.resolved_ip,
      pinned_ip: decision.pinned_ip,
      response,
      hops,
      transport_called: true,
      transport_connections_this_request: transport.connections.length - startConnections,
      synthetic: true,
    };
  }
  throw new Error('unreachable redirect loop guard');
}
