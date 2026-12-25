import { isIP } from 'node:net';

function parseIpv4Parts(host) {
  const parts = host.split('.');
  if (parts.length !== 4) return null;
  const nums = [];
  for (const part of parts) {
    if (!/^(0x[0-9a-f]+|\d+)$/i.test(part)) return null;
    let value;
    if (/^0x/i.test(part)) value = Number.parseInt(part.slice(2), 16);
    else if (/^0\d+$/.test(part) && part.length > 1) value = Number.parseInt(part, 8); // leading-zero octal form
    else value = Number.parseInt(part, 10);
    if (!Number.isInteger(value) || value < 0 || value > 255) return null;
    nums.push(value);
  }
  return nums;
}

/**
 * Parse legacy IPv4 encodings (integer, hex, dotted hex/octal) and IPv4-mapped IPv6
 * into a canonical dotted-quad. Real OS resolvers accept several of these shorthand
 * forms; a string-equality blocklist ("host === 169.254.169.254") does not.
 */
export function parseIpLiteral(host) {
  if (typeof host !== 'string') return null;
  let value = host.trim().toLowerCase();
  if (value.startsWith('[') && value.endsWith(']')) value = value.slice(1, -1);
  if (value === '') return null;
  // Integer form: 2852039166 -> 169.254.169.254
  if (/^\d+$/.test(value)) {
    const n = Number.parseInt(value, 10);
    if (!Number.isSafeInteger(n) || n < 0 || n > 0xffffffff) return null;
    return [n >>> 24, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff].join('.');
  }
  // Hex integer form: 0xa9fea9fe -> 169.254.169.254
  if (/^0x[0-9a-f]+$/i.test(value)) {
    const n = Number.parseInt(value.slice(2), 16);
    if (!Number.isSafeInteger(n) || n < 0 || n > 0xffffffff) return null;
    return [n >>> 24, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff].join('.');
  }
  // Dotted forms (decimal, hex, octal parts).
  if (value.includes('.')) {
    const parts = parseIpv4Parts(value);
    if (parts) return parts.join('.');
  }
  // IPv4-mapped IPv6: ::ffff:169.254.169.254 or ::ffff:a9fe:a9fe
  const mapped = value.match(/^(?:0*:)*:ffff:(.+)$/);
  if (mapped) {
    const tail = mapped[1];
    if (tail.includes('.')) {
      const parts = parseIpv4Parts(tail);
      if (parts) return parts.join('.');
    }
    const groups = tail.split(':');
    if (groups.length === 2 && groups.every((group) => /^[0-9a-f]{1,4}$/.test(group))) {
      const hi = Number.parseInt(groups[0], 16);
      const lo = Number.parseInt(groups[1], 16);
      return [hi >> 8, hi & 0xff, lo >> 8, lo & 0xff].join('.');
    }
  }
  return null;
}

export function isIpLiteral(host) {
  return parseIpLiteral(host) !== null || isIP(host) !== 0;
}

function ipv4ToInt(ip) {
  const parts = ip.split('.').map((part) => Number.parseInt(part, 10));
  return ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
}

export function isInCidr(ip, cidr) {
  if (typeof cidr !== 'string') throw new TypeError('cidr must be a string');
  const [network, prefixRaw] = cidr.split('/');
  const prefix = Number.parseInt(prefixRaw ?? '32', 10);
  const canonical = parseIpLiteral(ip) ?? ip;
  if (!canonical.includes('.')) return false;
  const networkCanonical = parseIpLiteral(network);
  if (!networkCanonical) return false;
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  return (ipv4ToInt(canonical) & mask) === (ipv4ToInt(networkCanonical) & mask);
}

function isBlockedIpv6(ip) {
  const value = ip.toLowerCase();
  if (value === '::1' || value === '::') return true;
  if (value.startsWith('fe8') || value.startsWith('fe9') || value.startsWith('fea') || value.startsWith('feb')) return true; // fe80::/10
  if (value.startsWith('fc') || value.startsWith('fd')) return true; // fc00::/7
  return false;
}

/**
 * Normalize a host and decide whether it is a blocked destination address.
 * Only IPv4 literals and a small IPv6 check are modeled; IPv4-mapped IPv6/legacy
 * forms are canonicalized first so 2852039166, 0xa9fea9fe, and [::ffff:169.254.169.254]
 * all resolve to 169.254.169.254 and hit the metadata/link-local block.
 */
export function normalizeAddress(host, resolved) {
  const literal = parseIpLiteral(host);
  if (literal) return literal;
  if (host) {
    const bare = host.trim().toLowerCase().replace(/^\[|\]$/g, '');
    if (isIP(bare) === 6) return bare;
  }
  if (resolved) {
    const canonical = parseIpLiteral(resolved) ?? resolved;
    return canonical;
  }
  return null;
}

export function isBlockedAddress(host, resolved = null, blockedCidrs = []) {
  const canonical = normalizeAddress(host, resolved);
  if (!canonical) return false;
  if (!canonical.includes('.')) {
    if (isBlockedIpv6(canonical)) return true;
    return blockedCidrs.some((cidr) => cidr.includes(':') && isInCidr(canonical, cidr));
  }
  return blockedCidrs.some((cidr) => {
    if (cidr.includes(':')) return false;
    try {
      return isInCidr(canonical, cidr);
    } catch {
      return false;
    }
  });
}

export function isAllowedAddress(ip, allowedCidrs = []) {
  const canonical = parseIpLiteral(ip) ?? ip;
  if (!canonical || !canonical.includes('.')) return false;
  return allowedCidrs.some((cidr) => !cidr.includes(':') && isInCidr(canonical, cidr));
}
