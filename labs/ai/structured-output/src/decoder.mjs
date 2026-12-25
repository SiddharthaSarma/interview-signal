// Constrained decode toy: deterministic synthetic sampler policies emit tokens
// under the mask, one token at a time, and emit stream events.
//
// Policies:
//   target policy: matches a scripted valid output string (longest allowed token
//                  that is a prefix of the remaining target) — used for exact,
//                  deterministic traces and streaming/field-hint tests.
//   seeded policy: seeded PRNG chooses among allowed tokens — used to show every
//                  completed constrained output validates regardless of choices.
//
// The decode loop enforces: prefix-closure (only mask-allowed tokens), EOS only
// in accepting states, maxTokens cut -> terminal `length`, transport drop ->
// terminal `incomplete`, and validation before `completed` is marked final.
import { computeMask, applyToken } from './mask.mjs';
import { completedTopLevelFields } from './streaming.mjs';

export class PolicyError extends Error {
  constructor(code, message) {
    super(`${code}: ${message}`);
    this.name = 'PolicyError';
    this.code = code;
  }
}

/** Small deterministic PRNG (mulberry32). Fixed seed => identical token trace. */
export function mulberry32(seed) {
  let state = seed >>> 0;
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Deterministic policy that emits a scripted target string using the longest
 * allowed token matching the next characters. Throws E_TARGET_STUCK if the
 * target is not representable under the mask (a useful tokenizer-alignment or
 * schema/target mismatch check).
 */
export function makeTargetPolicy(target) {
  return {
    name: 'target-policy',
    pick({ allowedIds, eosAllowed, tokenizer, consumedLength }) {
      const remaining = target.slice(consumedLength);
      if (remaining.length === 0) {
        if (eosAllowed) return tokenizer.eosId;
        throw new PolicyError('E_TARGET_STUCK', 'target exhausted but EOS is not allowed in this state');
      }
      let bestId = null;
      let bestLength = -1;
      for (const id of allowedIds) {
        const text = tokenizer.tokens[id];
        if (text.length > bestLength && remaining.startsWith(text)) {
          bestId = id;
          bestLength = text.length;
        }
      }
      if (bestId === null) {
        throw new PolicyError(
          'E_TARGET_STUCK',
          `no allowed token matches target remainder ${JSON.stringify(remaining)} at prefix ${JSON.stringify(target.slice(0, consumedLength))}`
        );
      }
      return bestId;
    }
  };
}

/**
 * Seed-driven policy: chooses among allowed tokens with a fixed-seed PRNG.
 * At an accepting state it chooses EOS with probability 1/4 (or when forced).
 */
export function makeSeededPolicy(seed) {
  const rng = mulberry32(seed);
  return {
    name: `seeded-policy-${seed}`,
    pick({ allowedIds, eosAllowed, tokenizer }) {
      if (allowedIds.length === 0) {
        if (eosAllowed) return tokenizer.eosId;
        throw new PolicyError('E_EMPTY_MASK', 'no allowed continuation and EOS is not allowed');
      }
      if (eosAllowed && rng() < 0.25) return tokenizer.eosId;
      return allowedIds[Math.floor(rng() * allowedIds.length)];
    }
  };
}

function defaultValidate(text) {
  try {
    return { ok: true, value: JSON.parse(text), errors: [] };
  } catch (error) {
    return { ok: false, value: undefined, errors: [{ code: 'E_PARSE', path: '$', message: error.message, repairable: true }] };
  }
}

/**
 * Run the constrained decode loop.
 * @param {object} options
 * @param {object} options.artifact compiled language trie
 * @param {object} options.tokenizer toy tokenizer
 * @param {object} options.schema top-level schema object (for field hints)
 * @param {{name:string, pick:Function}} options.policy
 * @param {number} [options.maxTokens=64]
 * @param {number|null} [options.dropAfterTokens=null] simulate transport drop
 * @param {AbortSignal|null} [options.signal=null] simulate client cancellation
 * @param {(text:string)=>object} [options.validate] application validation; called
 *        only when EOS is reached in an accepting state
 * @param {number} [options.maxSteps=512]
 * @returns {{events:Array, tokens:number[], text:string, terminal:object, steps:number, policy:string}}
 */
export function decodeConstrained({
  artifact,
  tokenizer,
  schema,
  policy,
  maxTokens = 64,
  dropAfterTokens = null,
  signal = null,
  validate = defaultValidate,
  maxSteps = 512
}) {
  const events = [];
  const tokens = [];
  let text = '';
  let stateId = artifact.root;
  let seq = 0;
  let terminal = null;
  const hintsEmitted = new Set();

  const emitTerminal = (fields) => {
    const event = {
      type: 'terminal',
      kind: 'terminal',
      seq: seq++,
      status: fields.status,
      finishReason: fields.finishReason,
      reason: fields.reason ?? null,
      final: fields.status === 'completed',
      terminal: true,
      provisional: false,
      validated: fields.status === 'completed',
      text,
      tokenCount: tokens.length,
      errors: fields.errors ?? []
    };
    if (fields.value !== undefined) event.value = fields.value;
    events.push(event);
    terminal = event;
  };

  for (let step = 0; step < maxSteps; step++) {
    if (signal?.aborted) {
      emitTerminal({
        status: 'cancelled',
        finishReason: 'cancelled',
        reason: 'client_cancelled',
        errors: [{ code: 'E_CANCELLED', path: '$', message: 'decode cancelled by client signal', repairable: false }]
      });
      break;
    }
    if (tokens.length >= maxTokens) {
      emitTerminal({
        status: 'length',
        finishReason: 'length',
        reason: 'max_tokens',
        errors: [{ code: 'E_TRUNCATED', path: '$', message: `maxTokens=${maxTokens} reached before EOS; output is not a valid completed object`, repairable: true }]
      });
      break;
    }
    if (dropAfterTokens !== null && tokens.length >= dropAfterTokens) {
      emitTerminal({
        status: 'incomplete',
        finishReason: 'transport_drop',
        reason: 'transport_drop',
        errors: [{ code: 'E_TRANSPORT_DROP', path: '$', message: 'stream dropped before terminal event; treat as incomplete', repairable: true }]
      });
      break;
    }

    const { allowedIds, eosAllowed } = computeMask(artifact, stateId, tokenizer);
    let tokenId;
    try {
      tokenId = policy.pick({ allowedIds, eosAllowed, tokenizer, step, consumedLength: text.length, stateId });
    } catch (error) {
      emitTerminal({
        status: 'error',
        finishReason: 'policy_error',
        reason: error.code ?? 'E_POLICY',
        errors: [{ code: error.code ?? 'E_POLICY', path: '$', message: error.message, repairable: false }]
      });
      break;
    }
    if (!Number.isInteger(tokenId) || tokenId < 0 || tokenId > tokenizer.eosId) {
      emitTerminal({
        status: 'error',
        finishReason: 'policy_error',
        reason: 'E_POLICY_TOKEN',
        errors: [{ code: 'E_POLICY_TOKEN', path: '$', message: `policy returned invalid token id ${tokenId}`, repairable: false }]
      });
      break;
    }
    if (tokenId === tokenizer.eosId) {
      if (!eosAllowed) {
        emitTerminal({
          status: 'error',
          finishReason: 'eos_not_allowed',
          reason: 'E_EOS_NOT_ALLOWED',
          errors: [{ code: 'E_EOS_NOT_ALLOWED', path: '$', message: 'policy selected EOS in a non-accepting state', repairable: false }]
        });
        break;
      }
      // EOS in an accepting state: validate before calling the object completed.
      const validation = validate(text);
      if (!validation || typeof validation.ok !== 'boolean') {
        emitTerminal({
          status: 'error',
          finishReason: 'validator_error',
          reason: 'E_VALIDATOR',
          errors: [{ code: 'E_VALIDATOR', path: '$', message: 'validate callback returned an invalid result', repairable: false }]
        });
        break;
      }
      if (validation.ok) {
        emitTerminal({
          status: 'completed',
          finishReason: 'eos',
          reason: null,
          value: validation.value,
          errors: []
        });
      } else {
        emitTerminal({
          status: 'invalid',
          finishReason: 'eos',
          reason: 'validation_failed',
          errors: validation.errors ?? [{ code: 'E_VALIDATION', path: '$', message: 'validation failed', repairable: true }]
        });
      }
      break;
    }
    if (!allowedIds.includes(tokenId)) {
      emitTerminal({
        status: 'error',
        finishReason: 'mask_violation',
        reason: 'E_MASK_VIOLATION',
        errors: [{ code: 'E_MASK_VIOLATION', path: '$', message: `policy selected token ${tokenId} which is not allowed in state ${stateId}`, repairable: false }]
      });
      break;
    }
    const nextState = applyToken(artifact, stateId, tokenId, tokenizer);
    if (nextState === null) {
      emitTerminal({
        status: 'error',
        finishReason: 'alignment_error',
        reason: 'E_TOKEN_LEAVES_GRAMMAR',
        errors: [{ code: 'E_TOKEN_LEAVES_GRAMMAR', path: '$', message: `allowed token ${tokenId} left the grammar trie`, repairable: false }]
      });
      break;
    }
    stateId = nextState;
    const tokenText = tokenizer.tokens[tokenId];
    tokens.push(tokenId);
    text += tokenText;
    events.push({
      type: 'delta',
      kind: 'delta',
      seq: seq++,
      tokenId,
      token: tokenText,
      text,
      accumulatedLength: text.length,
      provisional: true,
      final: false
    });
    // Optional field-complete hints (provisional; not schema/semantic-validated).
    if (schema && schema.type === 'object') {
      for (const field of completedTopLevelFields(text, schema)) {
        if (hintsEmitted.has(field)) continue;
        hintsEmitted.add(field);
        events.push({
          type: 'field_complete',
          kind: 'field_complete',
          seq: seq++,
          field,
          text,
          provisional: true,
          final: false,
          hint: true
        });
      }
    }
  }

  if (terminal === null) {
    emitTerminal({
      status: 'error',
      finishReason: 'step_limit',
      reason: 'E_STEP_LIMIT',
      errors: [{ code: 'E_STEP_LIMIT', path: '$', message: `decode exceeded maxSteps=${maxSteps}`, repairable: false }]
    });
  }
  return { events, tokens, text, terminal, steps: tokens.length, policy: policy.name };
}
