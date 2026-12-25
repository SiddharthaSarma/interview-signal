// Test helpers. Everything runs in-process with a simulated clock; no sockets,
// timers, network, real credentials or hosted models are involved.
import { createWorld, createConnectedWorld } from '../src/world.mjs';
import { McpClient } from '../src/client.mjs';
import { SimulatedHttpLink } from '../src/transport.mjs';
import { SimulatedClock, pkceChallenge } from '../src/util.mjs';
import { AuditLog } from '../src/audit.mjs';

export { createWorld, createConnectedWorld };

/** Read a ticket straight from the simulated downstream store (authoritative state check). */
export function ticketPriority(world, ticketId) {
  return world.downstream.tickets[ticketId].priority;
}

/** Audit entries with a given source and event prefix. */
export function auditWhere(world, predicate) {
  return world.audit.entries.filter(predicate);
}

export function serverCalls(world, tool = null) {
  return world.audit.entries.filter((e) => e.source === 'server' && e.event === 'server.tool_call_completed' && (tool === null || e.tool === tool));
}

export function hostCalls(world, tool = null) {
  return world.audit.entries.filter((e) => e.source === 'host' && e.event === 'host.tools_call' && (tool === null || e.tool === tool));
}

export function assertNoSecretsInAudit(audit, secrets) {
  const blob = JSON.stringify(audit.entries);
  for (const secret of secrets) {
    if (secret && blob.includes(secret)) throw new Error(`secret material leaked into audit log: ${String(secret).slice(0, 12)}...`);
  }
}

/** Build a raw McpClient + link (no host policy) for wire-level negative tests. */
export async function createRawClient(world, overrides = {}) {
  const link = new SimulatedHttpLink(world.endpoint, { faults: overrides.faults ?? {} });
  const client = new McpClient({ link, clock: world.clock, audit: world.audit, ...overrides.clientOptions });
  return { client, link };
}

/** Mint a valid access token directly through the simulated authorization-code flow. */
export function mintUserToken(world, { subject = 'user:alice', scopes = world.as.fixture.initialScopes, resource = world.as.fixture.resource } = {}) {
  const challenge = pkceChallenge(world.as.fixture.pkce.codeVerifier);
  const result = world.as.authorize({
    client_id: world.as.fixture.clientId,
    redirect_uri: world.as.fixture.redirectUri,
    response_type: 'code',
    resource,
    scope: scopes.join(' '),
    state: 'test-state',
    code_challenge: challenge,
    code_challenge_method: 'S256',
    subject,
    consent: true,
  });
  if (result.error) throw new Error(`authorize failed: ${result.error}`);
  const tokenResult = world.as.token({
    grant_type: 'authorization_code',
    code: result.code,
    code_verifier: world.as.fixture.pkce.codeVerifier,
    client_id: world.as.fixture.clientId,
    redirect_uri: world.as.fixture.redirectUri,
    resource,
  });
  if (tokenResult.error) throw new Error(`token failed: ${tokenResult.error}`);
  return tokenResult.access_token;
}

/** Mint a valid token for another resource (a token not intended for the MCP server). */
export function mintTokenForOtherResource(world, { resource, scopes = ['tickets:read'], subject = 'user:alice', consent = true } = {}) {
  if (consent !== true) throw new Error('consent is always simulated as true in this helper');
  return mintUserToken(world, { subject, scopes, resource: resource ?? world.as.fixture.otherResource });
}

export { AuditLog, SimulatedClock };
