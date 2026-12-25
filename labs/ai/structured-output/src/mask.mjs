// Token masks over the prefix-trie grammar DFA.
//
// A mask is a per-vocabulary 0/1 vector (EOS at tokenizer.eosId). A token is
// allowed from state s iff every character of the token can be walked from s
// through existing trie nodes. Because every trie node is a prefix of at least
// one string in the schema language, this is exactly prefix-closure. EOS is
// allowed only at accepting states. Every legal prefix state has a non-empty
// mask because the toy tokenizer includes a single-character token for every
// character used by the schema language.

/** Walk the trie by a token string; returns the resulting state or null. */
export function advanceState(artifact, stateId, tokenText) {
  let cur = stateId;
  for (const ch of tokenText) {
    const next = artifact.nodes[cur].children.get(ch);
    if (next === undefined) return null;
    cur = next;
  }
  return cur;
}

/** Advance by a token id (EOS is not a state transition; returns null for EOS). */
export function applyToken(artifact, stateId, tokenId, tokenizer) {
  if (tokenId === tokenizer.eosId) return null;
  return advanceState(artifact, stateId, tokenizer.tokens[tokenId]);
}

/** Build the full mask for a state. */
export function computeMask(artifact, stateId, tokenizer) {
  const node = artifact.nodes[stateId];
  if (!node) throw new Error(`E_MASK_STATE: unknown state ${stateId}`);
  const mask = new Uint8Array(tokenizer.eosId + 1);
  const allowedIds = [];
  for (let id = 0; id < tokenizer.eosId; id++) {
    if (advanceState(artifact, stateId, tokenizer.tokens[id]) !== null) {
      allowedIds.push(id);
      mask[id] = 1;
    }
  }
  const eosAllowed = node.accepting;
  mask[tokenizer.eosId] = eosAllowed ? 1 : 0;
  return { stateId, allowedIds, eosAllowed, mask };
}

export function isAccepting(artifact, stateId) {
  const node = artifact.nodes[stateId];
  if (!node) throw new Error(`E_MASK_STATE: unknown state ${stateId}`);
  return node.accepting;
}

/**
 * Check prefix-closure for an arbitrary allowed-token set at one state.
 * Returns a list of violations (empty = that mask is prefix-closed).
 * A correct mask has none; a broken first-byte-only mask triggers
 * E_ALLOWED_TOKEN_LEAVES_TRIE.
 */
export function checkPrefixClosure(artifact, stateId, allowedIds, tokenizer) {
  const violations = [];
  for (const id of allowedIds) {
    const next = advanceState(artifact, stateId, tokenizer.tokens[id]);
    if (next === null) {
      violations.push({
        code: 'E_ALLOWED_TOKEN_LEAVES_TRIE',
        stateId,
        tokenId: id,
        token: tokenizer.tokens[id]
      });
    }
  }
  return violations;
}

/**
 * Exhaustively check the four mask invariants for a correct mask implementation:
 *  1. prefix-closure: every allowed token stays inside the language trie;
 *  2. EOS allowed only in accepting states (and allowed in every accepting state);
 *  3. a reachable state with a legal continuation has a non-empty mask;
 *  4. leaves are accepting (no dead non-final state).
 * Returns {ok, violations, statesChecked, allowedChecks, eosChecks}.
 */
export function assertMaskInvariants(artifact, tokenizer) {
  const violations = [];
  let statesChecked = 0;
  let allowedChecks = 0;
  let eosChecks = 0;
  for (const node of artifact.nodes) {
    statesChecked++;
    const { allowedIds, eosAllowed } = computeMask(artifact, node.id, tokenizer);
    eosChecks++;
    if (eosAllowed !== node.accepting) {
      violations.push({
        code: node.accepting ? 'E_EOS_MISSING_IN_ACCEPTING' : 'E_EOS_OUTSIDE_ACCEPTING',
        stateId: node.id
      });
    }
    const hasChildren = node.children.size > 0;
    if (hasChildren && allowedIds.length === 0) {
      violations.push({ code: 'E_EMPTY_MASK', stateId: node.id, reason: 'state has legal continuations but no allowed token' });
    }
    if (!hasChildren && !node.accepting) {
      violations.push({ code: 'E_DEAD_NON_FINAL_STATE', stateId: node.id });
    }
    if (!hasChildren && node.accepting && allowedIds.length !== 0) {
      violations.push({ code: 'E_TOKENS_ALLOWED_PAST_FINAL', stateId: node.id });
    }
    for (const id of allowedIds) {
      allowedChecks++;
      const next = advanceState(artifact, node.id, tokenizer.tokens[id]);
      if (next === null) {
        violations.push({ code: 'E_ALLOWED_TOKEN_LEAVES_TRIE', stateId: node.id, tokenId: id, token: tokenizer.tokens[id] });
      }
    }
  }
  return { ok: violations.length === 0, violations, statesChecked, allowedChecks, eosChecks };
}

/** Human-readable mask for diagnostics/tests. */
export function describeMask(artifact, stateId, tokenizer) {
  const { allowedIds, eosAllowed } = computeMask(artifact, stateId, tokenizer);
  const tokens = allowedIds.map((id) => tokenizer.tokens[id]);
  if (eosAllowed) tokens.push(tokenizer.eosText);
  return tokens;
}
