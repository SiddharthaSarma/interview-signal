// Simulated user decisions. Every callback is deterministic and records a call
// counter so tests can assert whether the user was even asked. No real user,
// model or consent UI is involved.
import { userDecisionsFixture } from './fixtures.mjs';

export function createSimulatedUser({ overrides = {} } = {}) {
  const config = { ...userDecisionsFixture, ...overrides };
  const calls = { consent: 0, stepUpConsent: 0, approval: 0, sampling: 0, elicitation: 0 };

  async function resolve(value, input, extra = {}) {
    return typeof value === 'function' ? value(input) : value;
  }

  return {
    calls,
    async consent(input) {
      calls.consent += 1;
      return resolve(config.initialConsent, input);
    },
    async consentStepUp(input) {
      calls.stepUpConsent += 1;
      return resolve(config.stepUpConsent, input);
    },
    async approveAction(input) {
      calls.approval += 1;
      const value = await resolve(config.approveAction, input);
      if (value === true) {
        // A well-behaved approval UI returns the exact binding it approved.
        return {
          approved: true,
          tool: input.tool,
          argsHash: input.argsHash,
          subject: input.subject,
          actor: input.actor,
          approvedAtTick: input.requestedAtTick,
        };
      }
      return value && typeof value === 'object' ? value : { approved: false, reason: 'simulated_user_declined' };
    },
    async approveSampling(input) {
      calls.sampling += 1;
      const value = await resolve(config.samplingApproval, input);
      return typeof value === 'boolean' ? value : Boolean(value?.approved);
    },
    async answerElicitation(input) {
      calls.elicitation += 1;
      const value = await resolve(config.elicitation, input);
      return value;
    },
  };
}
