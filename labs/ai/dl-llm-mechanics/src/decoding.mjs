// Deterministic next-token decoding strategies: greedy, temperature, top-k,
// top-p (nucleus), with optional seeded sampling.
//
// Contract:
//   - logits: non-empty 1-D array of numbers; finite or -Infinity (masked);
//     NaN and +Infinity are rejected; at least one finite logit is required;
//   - strategy 'greedy': argmax of the raw logits; ties go to the SMALLEST token
//     id; temperature/topK/topP/rng are ignored for greedy;
//   - strategy 'sample': temperature must be finite and > 0; logits are divided
//     by temperature, then softmax (stable). topK (integer >= 1) keeps the K
//     most probable tokens (ties at the cut go to smaller ids); topK larger
//     than the number of tokens is clamped. topP (in (0, 1]) keeps tokens in
//     descending-probability order until cumulative probability >= topP
//     (always at least one token; ties sorted by smaller id). topP = 1 means no
//     nucleus filtering. Kept probabilities are renormalized;
//   - sampling uses the injected rng() once, which must return a number in
//     [0, 1). Kept tokens are walked in ASCENDING token-id order with cumulative
//     normalized probabilities; the token whose cumulative interval contains
//     the draw is returned (u < cumulative; last token catches the remainder).
//     This makes seeded draws reproducible and simple to hand-check;
//   - returned probability is the probability of the chosen token in the final
//     sampling distribution (for greedy: 1, since the greedy choice is certain
//     under the greedy policy);
//   - `kept` lists the final sampling distribution sorted by ascending token
//     id (probability normalized, sums to 1).
//
// "Decoding edge fixtures" cover greedy ties, masked -Infinity scores, topK
// clamping/ties, topP boundaries (including one-token nucleus and topP=1),
// temperature sharpening, and seeded sampling; invalid options raise.

import { softmax } from './softmax.mjs';

function validateLogits(logits) {
  if (!Array.isArray(logits)) throw new TypeError('logits must be an array of numbers');
  if (logits.length === 0) throw new RangeError('logits must be non-empty');
  let finite = 0;
  for (let i = 0; i < logits.length; i += 1) {
    const value = logits[i];
    if (typeof value !== 'number') throw new TypeError(`logits[${i}] must be a number`);
    if (Number.isNaN(value) || value === Infinity) {
      throw new RangeError(`logits[${i}]=${value}: logits must be finite or -Infinity for masked entries`);
    }
    if (value > -Infinity) finite += 1;
  }
  if (finite === 0) throw new RangeError('at least one logit must be finite');
  return logits;
}

function validateSamplingOptions({ temperature, topK, topP, rng }) {
  if (typeof temperature !== 'number' || !Number.isFinite(temperature) || temperature <= 0) {
    throw new RangeError('temperature must be a positive finite number for sampling (use greedy for argmax)');
  }
  if (topK !== null && topK !== undefined) {
    if (!Number.isInteger(topK) || topK < 1) throw new RangeError('topK must be a positive integer or null');
  }
  if (topP !== null && topP !== undefined) {
    if (typeof topP !== 'number' || !Number.isFinite(topP) || topP <= 0 || topP > 1) {
      throw new RangeError('topP must be in (0, 1] or null');
    }
  }
  if (typeof rng !== 'function') throw new TypeError('sampling needs an injected rng() function');
  return { topK: topK ?? null, topP: topP ?? null };
}

function sortedByProbability(entries) {
  return [...entries].sort((a, b) => b.probability - a.probability || a.id - b.id);
}

/**
 * Select the next token from logits.
 *
 * @param {number[]} logits
 * @param {object} [options]
 * @param {'greedy'|'sample'} [options.strategy='greedy']
 * @param {number} [options.temperature=1]
 * @param {number|null} [options.topK=null]
 * @param {number|null} [options.topP=null]
 * @param {(() => number)|null} [options.rng=null]
 * @returns {{tokenId:number, probability:number, kept:{id:number, probability:number}[], strategy:string, rngDraw:number|null}}
 */
export function selectNextToken(logits, options = {}) {
  validateLogits(logits);
  const { strategy = 'greedy', temperature = 1, topK = null, topP = null, rng = null } = options;
  if (strategy !== 'greedy' && strategy !== 'sample') {
    throw new RangeError("strategy must be 'greedy' or 'sample'");
  }
  if (strategy === 'greedy') {
    let best = 0;
    for (let i = 1; i < logits.length; i += 1) {
      if (logits[i] > logits[best]) best = i; // strict > keeps the smaller id on ties
    }
    return {
      tokenId: best,
      probability: 1,
      kept: [{ id: best, probability: 1 }],
      strategy: 'greedy',
      rngDraw: null,
    };
  }

  const { topK: k, topP: p } = validateSamplingOptions({ temperature, topK, topP, rng });
  const scaled = logits.map((value) => (value === -Infinity ? -Infinity : value / temperature));
  for (let i = 0; i < scaled.length; i += 1) {
    if (scaled[i] === Infinity) throw new RangeError('temperature too small: scaled logits overflowed; increase temperature or clip logits');
  }
  const probabilities = softmax(scaled);
  let entries = probabilities
    .map((probability, id) => ({ id, probability }))
    .filter((entry) => entry.probability > 0);
  entries = sortedByProbability(entries);

  if (k !== null) entries = entries.slice(0, Math.min(k, entries.length));

  if (p !== null && p < 1) {
    const nucleus = [];
    let cumulative = 0;
    for (let i = 0; i < entries.length; i += 1) {
      nucleus.push(entries[i]);
      cumulative += entries[i].probability;
      if (cumulative >= p - 1e-12) break; // always include the token that crosses topP
    }
    entries = nucleus;
  }

  const mass = entries.reduce((sum, entry) => sum + entry.probability, 0);
  if (!(mass > 0)) throw new RangeError('no tokens remain after filtering');
  const kept = entries
    .map((entry) => ({ id: entry.id, probability: entry.probability / mass }))
    .sort((a, b) => a.id - b.id);

  const draw = rng();
  if (typeof draw !== 'number' || !Number.isFinite(draw) || draw < 0 || draw >= 1) {
    throw new RangeError(`rng() must return a number in [0, 1) (got ${JSON.stringify(draw)})`);
  }
  let cumulative = 0;
  let chosen = kept[kept.length - 1];
  for (let i = 0; i < kept.length; i += 1) {
    cumulative += kept[i].probability;
    if (draw < cumulative) {
      chosen = kept[i];
      break;
    }
  }
  return {
    tokenId: chosen.id,
    probability: chosen.probability,
    kept,
    strategy: 'sample',
    rngDraw: draw,
  };
}
