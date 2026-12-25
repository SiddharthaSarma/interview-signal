// Shared helpers for the MCP identity & streaming-resilience lab.
// Node built-ins only (Node v22.22.1, ESM). All protocol behavior modeled here is
// pinned to the MCP 2025-06-18 revision unless a comment says otherwise; see README.

import { createHash } from 'node:crypto';

export const PROTOCOL_REVISION = '2025-06-18';
export const CLIENT_PROTOCOL_VERSIONS = ['2025-06-18'];
export const JSONRPC_VERSION = '2.0';

export const ErrorCodes = Object.freeze({
  parseError: -32700,
  invalidRequest: -32600,
  methodNotFound: -32601,
  invalidParams: -32602,
  internalError: -32603,
  // Implementation-defined auth error code used for HTTP 403 insufficient_scope bodies.
  insufficientScope: -32001,
});

/** Deterministic simulated clock. Time only advances when code or a test advances it. */
export class SimulatedClock {
  constructor(start = 0) {
    this.tick = start;
  }
  now() {
    return this.tick;
  }
  advance(ms) {
    if (!Number.isFinite(ms) || ms < 0) throw new Error(`invalid clock advance: ${ms}`);
    this.tick += ms;
    return this.tick;
  }
}

export class RpcError extends Error {
  constructor(code, message, data) {
    super(message);
    this.name = 'RpcError';
    this.code = code;
    this.data = data;
  }
}

/** HTTP-level error surfaced by the client transport to the host policy layer. */
export class McpHttpError extends Error {
  constructor(status, { wwwAuthenticate = null, body = null, message = null, headers = {} } = {}) {
    super(message ?? `MCP HTTP error ${status}`);
    this.name = 'McpHttpError';
    this.status = status;
    this.wwwAuthenticate = wwwAuthenticate;
    this.body = body;
    this.headers = headers;
  }
}

/** The SSE connection ended before the request produced a response. Recoverable via GET + Last-Event-ID. */
export class ConnectionDropped extends Error {
  constructor(message = 'simulated SSE connection dropped') {
    super(message);
    this.name = 'ConnectionDropped';
  }
}

/** The server returned 404 for the session (or the session was terminated). Re-initialize required. */
export class SessionExpiredError extends Error {
  constructor(message = 'MCP session expired or unknown (HTTP 404)') {
    super(message);
    this.name = 'SessionExpiredError';
  }
}

export class TransportError extends Error {
  constructor(message, extra = {}) {
    super(message);
    this.name = 'TransportError';
    Object.assign(this, extra);
  }
}

export class CancelledError extends Error {
  constructor(reason = 'cancelled') {
    super(reason);
    this.name = 'CancelledError';
  }
}

export class SessionTerminatedError extends Error {
  constructor() {
    super('session terminated while request was in flight');
    this.name = 'SessionTerminatedError';
  }
}

/** Thrown by server preflight when a valid token lacks a tool's required scope (HTTP 403). */
export class AuthChallengeError extends Error {
  constructor({ requiredScopes = [], grantedScopes = [], missingScopes = [], error = 'insufficient_scope', errorDescription = '' } = {}) {
    super(error);
    this.name = 'AuthChallengeError';
    this.status = 403;
    this.error = error;
    this.requiredScopes = requiredScopes;
    this.grantedScopes = grantedScopes;
    this.missingScopes = missingScopes;
    this.errorDescription = errorDescription;
  }
}

export class UnsupportedProtocolVersionError extends Error {  constructor(serverVersion, clientVersions) {
    super(`server negotiated protocol version ${serverVersion}, which the client does not support`);
    this.name = 'UnsupportedProtocolVersionError';
    this.serverVersion = serverVersion;
    this.clientVersions = clientVersions;
  }
}

export class OAuthError extends Error {
  constructor(error, description = null, extra = {}) {
    super(`${error}${description ? `: ${description}` : ''}`);
    this.name = 'OAuthError';
    this.error = error;
    this.description = description;
    Object.assign(this, extra);
  }
}

/** Deterministic stable JSON: object keys sorted recursively, arrays preserved. */
export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((v) => canonicalJson(v)).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`;
}

export function clone(value) {
  return value === undefined ? undefined : structuredClone(value);
}

export function deepFreeze(value) {
  if (value === null || typeof value !== 'object') return value;
  for (const key of Object.keys(value)) deepFreeze(value[key]);
  return Object.freeze(value);
}

export function sha256Hex(input) {
  return createHash('sha256').update(input).digest('hex');
}

/** PKCE S256 code_challenge = BASE64URL(SHA256(ASCII(code_verifier))); 43 chars for a 32-byte digest. */
export function pkceChallenge(codeVerifier) {
  return createHash('sha256').update(String(codeVerifier), 'utf8').digest('base64url');
}

export function b64url(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(String(input), 'utf8');
  return buf.toString('base64url');
}

/** Unverified decode of a simulated compact token. Never use this for authorization. */
export function decodeToken(token) {
  const parts = String(token).split('.');
  if (parts.length !== 3) throw new Error('malformed simulated token');
  return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
}

/** Parse `WWW-Authenticate: Bearer key="value", key2=value` into { scheme, params }. */
export function parseWWWAuthenticate(header) {
  if (!header || typeof header !== 'string') return { scheme: null, params: {} };
  const match = /^\s*(\w+)\s*(.*)$/.exec(header);
  if (!match) return { scheme: null, params: {} };
  const scheme = match[1];
  const params = {};
  const rest = match[2] ?? '';
  const re = /([a-zA-Z_][\w-]*)\s*=\s*(?:"([^"]*)"|([^\s,]+))/g;
  let m;
  while ((m = re.exec(rest)) !== null) params[m[1]] = m[2] ?? m[3];
  return { scheme, params };
}

export function bearerToken(authorizationHeader) {
  if (!authorizationHeader || typeof authorizationHeader !== 'string') return null;
  const m = /^Bearer\s+(\S+)$/i.exec(authorizationHeader.trim());
  return m ? m[1] : null;
}

/** Split a token `scope` claim into an array. */
export function scopesOf(claims) {
  return typeof claims?.scope === 'string' && claims.scope.length > 0 ? claims.scope.split(' ') : [];
}

// ---------------------------------------------------------------------------
// Minimal JSON Schema subset validator for the fixture schemas (draft 2020-12
// keywords used by this lab: type, properties, required, additionalProperties,
// enum, items, minLength, maxLength, minimum, maximum). Not a full validator.
// ---------------------------------------------------------------------------

function typeOfJson(value) {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (Number.isInteger(value)) return 'integer';
  return typeof value;
}

function typeMatches(expected, value) {
  const actual = typeOfJson(value);
  if (expected === actual) return true;
  if (expected === 'number' && actual === 'integer') return true;
  return false;
}

export function validateSchema(schema, value, path = '$') {
  const issues = [];
  if (!schema || typeof schema !== 'object') return issues;
  if (schema.type !== undefined) {
    const allowed = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!allowed.some((t) => typeMatches(t, value))) {
      issues.push({ path, message: `expected ${allowed.join('|')}, got ${typeOfJson(value)}` });
      return issues;
    }
  }
  if (schema.enum !== undefined && !schema.enum.some((candidate) => canonicalJson(candidate) === canonicalJson(value))) {
    issues.push({ path, message: `must be one of ${JSON.stringify(schema.enum)}` });
  }
  if (typeof value === 'string') {
    if (schema.minLength !== undefined && value.length < schema.minLength) {
      issues.push({ path, message: `shorter than minLength ${schema.minLength}` });
    }
    if (schema.maxLength !== undefined && value.length > schema.maxLength) {
      issues.push({ path, message: `longer than maxLength ${schema.maxLength}` });
    }
  }
  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) issues.push({ path, message: `below minimum ${schema.minimum}` });
    if (schema.maximum !== undefined && value > schema.maximum) issues.push({ path, message: `above maximum ${schema.maximum}` });
  }
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) issues.push({ path, message: `fewer than ${schema.minItems} items` });
    if (schema.maxItems !== undefined && value.length > schema.maxItems) issues.push({ path, message: `more than ${schema.maxItems} items` });
    if (schema.items) {
      value.forEach((item, i) => issues.push(...validateSchema(schema.items, item, `${path}[${i}]`)));
    }
  }
  if (typeOfJson(value) === 'object') {
    const props = schema.properties ?? {};
    const required = schema.required ?? [];
    for (const key of required) {
      if (!(key in value)) issues.push({ path: `${path}.${key}`, message: 'is required' });
    }
    for (const [key, propSchema] of Object.entries(props)) {
      if (key in value) issues.push(...validateSchema(propSchema, value[key], `${path}.${key}`));
    }
    for (const key of Object.keys(value)) {
      if (key in props) continue;
      if (schema.additionalProperties === false) {
        issues.push({ path: `${path}.${key}`, message: 'is not allowed (additionalProperties: false)' });
      } else if (schema.additionalProperties && typeof schema.additionalProperties === 'object') {
        issues.push(...validateSchema(schema.additionalProperties, value[key], `${path}.${key}`));
      }
    }
  }
  return issues;
}

// ---------------------------------------------------------------------------
// JSON-RPC 2.0 helpers (MCP 2025-06-18 removed JSON-RPC batching).
// ---------------------------------------------------------------------------

export function rpcRequest(id, method, params) {
  const message = { jsonrpc: JSONRPC_VERSION, id, method };
  if (params !== undefined) message.params = params;
  return message;
}

export function rpcNotification(method, params) {
  const message = { jsonrpc: JSONRPC_VERSION, method };
  if (params !== undefined) message.params = params;
  return message;
}

export function rpcResult(id, result) {
  return { jsonrpc: JSONRPC_VERSION, id, result };
}

export function rpcError(id, code, message, data) {
  const error = { code, message };
  if (data !== undefined) error.data = data;
  return { jsonrpc: JSONRPC_VERSION, id, error };
}

export function isJsonRpcResponse(message) {
  return Boolean(
    message &&
      typeof message === 'object' &&
      message.jsonrpc === JSONRPC_VERSION &&
      !('method' in message) &&
      'id' in message &&
      ('result' in message || 'error' in message),
  );
}

export function isJsonRpcRequest(message) {
  return Boolean(message && typeof message === 'object' && message.jsonrpc === JSONRPC_VERSION && typeof message.method === 'string' && 'id' in message);
}

export function isJsonRpcNotification(message) {
  return Boolean(message && typeof message === 'object' && message.jsonrpc === JSONRPC_VERSION && typeof message.method === 'string' && !('id' in message));
}
