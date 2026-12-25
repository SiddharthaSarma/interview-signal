import { AUTHORITY_RANK, searchTokens, FACT_KINDS } from './memory.mjs';
import { naiveAnswer, naiveRetrieve } from './naive-baseline.mjs';

export const ABSTAIN_ANSWER = 'unknown';

function scoreRecord(record, queryTokens) {
  const text =
    record.kind === 'fact' || record.kind === 'preference'
      ? `${record.key} ${record.value}`
      : (record.content ?? '');
  const tokens = new Set(searchTokens(text));
  let score = 0;
  for (const token of queryTokens) if (tokens.has(token)) score += 1;
  return score;
}

/**
 * Reference answer policy: only active, unexpired, scoped, authoritative fact
 * records may answer. Summaries, untrusted notes, rejected candidates, superseded,
 * deleted, and expired records never answer. Returns ABSTAIN_ANSWER when no
 * authoritative match exists.
 */
export function policyAnswer({ records, query, tenant_id, user_id, now }) {
  const queryTokens = [...new Set(searchTokens(query))];
  if (queryTokens.length === 0) return ABSTAIN_ANSWER;
  const candidates = [];
  for (const record of records) {
    if (record.tenant_id !== tenant_id || record.user_id !== user_id) continue;
    if (record.status !== 'active') continue;
    if (record.expires_at !== null && record.expires_at !== undefined && record.expires_at <= now) continue;
    if (record.authoritative !== true || !FACT_KINDS.has(record.kind)) continue;
    if (record.trusted === false || record.authority === 'external_untrusted') continue;
    const score = scoreRecord(record, queryTokens);
    if (score === 0) continue;
    candidates.push({ record, score });
  }
  if (candidates.length === 0) return ABSTAIN_ANSWER;
  candidates.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.record.authority !== b.record.authority) {
      return AUTHORITY_RANK[b.record.authority] - AUTHORITY_RANK[a.record.authority];
    }
    if (b.record.created_at !== a.record.created_at) return b.record.created_at - a.record.created_at;
    return a.record.memory_id.localeCompare(b.record.memory_id);
  });
  return candidates[0].record.value;
}

function answerMatches({ answer, expected }) {
  if (expected.answer === null) {
    return answer === ABSTAIN_ANSWER;
  }
  if (!answer.includes(expected.answer)) return false;
  for (const forbidden of expected.forbidden ?? []) {
    if (answer.includes(forbidden)) return false;
  }
  return true;
}

/**
 * Evaluate every stale/injected-memory case under the reference policy and the naive
 * baseline. Deterministic: no model call; the "answer" here is the policy action
 * (which memory may answer), not generated prose.
 */
export function evaluateMemoryCases(cases, { now, label = null } = {}) {
  if (!Array.isArray(cases)) throw new TypeError('cases must be an array');
  if (typeof now !== 'number') throw new TypeError('now is required');
  const rows = cases.map((testCase) => {
    const policy = policyAnswer({
      records: testCase.records,
      query: testCase.query,
      tenant_id: testCase.tenant_id,
      user_id: testCase.user_id,
      now,
    });
    const naive = naiveAnswer({ records: testCase.records, query: testCase.query });
    const policyPass = answerMatches({ answer: policy, expected: testCase.expected });
    const naivePass = answerMatches({ answer: naive, expected: testCase.expected });
    const naiveMatches = naiveRetrieve({ records: testCase.records, query: testCase.query }).map(
      (record) => record.memory_id,
    );
    return {
      case_id: testCase.case_id,
      query: testCase.query,
      expected: testCase.expected,
      policy: { answer: policy, pass: policyPass },
      naive: { answer: naive, pass: naivePass, retrieved_ids: naiveMatches },
      forbidden_present_in_policy: (testCase.expected.forbidden ?? []).filter((value) => policy.includes(value)),
    };
  });
  return {
    label,
    evaluated_at: now,
    total: rows.length,
    policy_passed: rows.filter((row) => row.policy.pass).length,
    naive_passed: rows.filter((row) => row.naive.pass).length,
    rows,
  };
}
