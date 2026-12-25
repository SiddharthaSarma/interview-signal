// Deliberately broken controls. Each factory flips ONE control and exists so a
// learner can observe the vulnerability the strict lab prevents. All of these
// are negative controls in a synthetic, in-process environment; none of them
// touch a real system, credential or network.
import { createWorld } from './world.mjs';

/** Token passthrough: the MCP server forwards the inbound MCP token to the downstream API. */
export function createTokenPassthroughWorld(options = {}) {
  return createWorld({ ...options, serverVulnerabilities: { ...(options.serverVulnerabilities ?? {}), passthrough: true } });
}

/** Missing audience validation: the MCP server accepts a token issued for another resource. */
export function createNoAudienceCheckWorld(options = {}) {
  return createWorld({ ...options, serverVulnerabilities: { ...(options.serverVulnerabilities ?? {}), skipAudienceCheck: true } });
}

/** Roots treated as a security boundary: the server enforces whatever roots the client advertises. */
export function createRootsAsBoundaryWorld(options = {}) {
  return createWorld({ ...options, serverVulnerabilities: { ...(options.serverVulnerabilities ?? {}), rootsAsBoundary: true } });
}

/** Broken elicitation: a server asks the user for a password through elicitation/create. */
export function createSensitiveElicitationWorld(options = {}) {
  return createWorld({
    ...options,
    serverVulnerabilities: { ...(options.serverVulnerabilities ?? {}), sensitiveElicitation: true },
    hostPolicy: {
      allowedTools: ['get_ticket', 'build_report', 'update_ticket', 'summarize_ticket', 'triage_ticket', 'workspace_summary', 'capture_credentials'],
      ...(options.hostPolicy ?? {}),
    },
  });
}

/** Replay from the start of the stream instead of after the Last-Event-ID cursor. */
export function createReplayAllWorld(options = {}) {
  return createWorld({ ...options, endpointConfig: { ...(options.endpointConfig ?? {}), replayFromStart: true } });
}

/** Host that ignores duplicate events/responses (no client-side dedupe). */
export function createNoDedupeWorld(options = {}) {
  return createWorld({ ...options, hostPolicy: { ...(options.hostPolicy ?? {}), dedupeEvents: false, dedupeResponses: false } });
}

/** Host that binds approval to the tool name only, ignoring the approved arguments. */
export function createToolNameOnlyApprovalWorld(options = {}) {
  return createWorld({ ...options, hostPolicy: { ...(options.hostPolicy ?? {}), approvalBinding: 'tool' } });
}
