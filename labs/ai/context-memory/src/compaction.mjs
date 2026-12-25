// History compaction with provenance. The summary is a derived, non-authoritative
// artifact: it keeps topics/keys and source IDs for audit and orientation, but it is
// not a substitute for authoritative state (facts in MemoryStore or the run state
// slot). Tests assert summaries cannot supersede facts or answer precise questions.

/** Deterministic extractive topic summary; values are deliberately not copied. */
export function summarizeTurns({ turns, session_id = null, now = 0 }) {
  if (!Array.isArray(turns) || turns.length === 0) throw new TypeError('summarizeTurns expects a non-empty array');
  const factKeys = [];
  const seenKeys = new Set();
  let userMessages = 0;
  let assistantMessages = 0;
  for (const turn of turns) {
    if (turn.role === 'user') userMessages += 1;
    else if (turn.role === 'assistant') assistantMessages += 1;
    for (const fact of turn.facts ?? []) {
      if (typeof fact.key === 'string' && !seenKeys.has(fact.key)) {
        seenKeys.add(fact.key);
        factKeys.push(fact.key);
      }
    }
  }
  const turnIds = turns.map((turn) => turn.turn_id ?? null);
  const eventIds = turns.map((turn) => turn.event_id ?? null).filter((id) => id !== null);
  const parts = [
    `Compacted ${turns.length} earlier turn${turns.length === 1 ? '' : 's'}`,
    session_id ? `from session ${session_id}` : null,
    factKeys.length > 0 ? `topics=${factKeys.join(', ')}` : null,
    `user_messages=${userMessages}`,
    `assistant_messages=${assistantMessages}`,
    `turn_ids=[${turnIds.join(', ')}]`,
  ].filter(Boolean);
  return {
    kind: 'summary',
    authoritative: false,
    content: `${parts.join('; ')}.`,
    provenance: {
      source: 'history_compaction',
      method: 'extractive-topics-v1',
      session_id,
      source_turn_ids: turnIds,
      source_event_ids: eventIds,
      created_at: now,
    },
    source_turn_ids: turnIds,
  };
}

/**
 * Split chronological turns into a kept recent tail and a compacted prefix.
 * If `turns.length <= keepRecent`, nothing is compacted.
 */
export function compactHistory({ turns, keepRecent = 2, session_id = null, now = 0, maxTurns = null } = {}) {
  if (!Array.isArray(turns)) throw new TypeError('turns must be an array');
  if (!Number.isInteger(keepRecent) || keepRecent < 0) throw new RangeError('keepRecent must be a non-negative integer');
  if (maxTurns !== null && (!Number.isInteger(maxTurns) || maxTurns < 0)) throw new RangeError('maxTurns must be non-negative or null');
  const limit = maxTurns === null ? keepRecent : Math.min(keepRecent, maxTurns);
  if (turns.length <= limit) {
    return { kept_turns: [...turns], compacted_turns: [], compacted_turn_ids: [], summary: null };
  }
  const cut = turns.length - limit;
  const compactedTurns = turns.slice(0, cut);
  const keptTurns = turns.slice(cut);
  const summary = summarizeTurns({ turns: compactedTurns, session_id, now });
  return {
    kept_turns: keptTurns,
    compacted_turns: compactedTurns,
    compacted_turn_ids: compactedTurns.map((turn) => turn.turn_id ?? null),
    summary,
  };
}

/** Persist a compaction summary into MemoryStore as a non-authoritative record. */
export function persistCompactionSummary({ store, tenant_id, user_id, summary, ttl_ms = null, memory_id = null, now = null }) {
  if (!summary) return null;
  return store.writeSummary({
    tenant_id,
    user_id,
    content: summary.content,
    provenance: summary.provenance,
    authority: 'model_inferred',
    source_turn_ids: summary.source_turn_ids,
    ttl_ms,
    memory_id,
    now,
  });
}
