// Deterministic in-process world for the lab: one simulated clock, one audit
// trail, one OAuth server, one downstream tickets API, one MCP server/endpoint,
// one fault-injecting client link and one host. Everything is synthetic.
import { SimulatedClock } from './util.mjs';
import { AuditLog } from './audit.mjs';
import { SimulatedAuthorizationServer, SimulatedDownstreamApi } from './identity.mjs';
import { McpServer } from './server.mjs';
import { McpEndpoint, SimulatedHttpLink } from './transport.mjs';
import { McpHost } from './host.mjs';
import { createSimulatedUser } from './simulated-user.mjs';

export function createWorld({
  serverConfig = {},
  serverVulnerabilities = {},
  endpointConfig = {},
  faults = {},
  downstreamStrict = true,
  userOverrides = {},
  hostPolicy = {},
  hostOptions = {},
  clientCapabilities = undefined,
  subject = 'user:alice',
  delegationActor = null,
  autoReauth = false,
} = {}) {
  const clock = new SimulatedClock(0);
  const audit = new AuditLog({ clock });
  const as = new SimulatedAuthorizationServer({ clock, audit });
  const downstream = new SimulatedDownstreamApi({ as, clock, audit, strict: downstreamStrict });
  const server = new McpServer({ as, clock, audit, downstream, config: serverConfig, vulnerabilities: serverVulnerabilities });
  const endpoint = new McpEndpoint({ server, as, clock, audit, config: endpointConfig });
  const link = new SimulatedHttpLink(endpoint, { faults });
  const user = createSimulatedUser({ overrides: userOverrides });
  const host = new McpHost({
    link,
    as,
    clock,
    audit,
    user,
    policy: hostPolicy,
    subject,
    delegationActor,
    autoReauth,
    ...(clientCapabilities !== undefined ? { clientCapabilities } : {}),
    ...hostOptions,
  });
  return { clock, audit, as, downstream, server, endpoint, link, user, host, oauth: host.oauth };
}

/** Create a world and complete discovery + authorization + initialize + tools/list. */
export async function createConnectedWorld(options = {}) {
  const world = createWorld(options);
  world.connection = await world.host.connect();
  return world;
}
