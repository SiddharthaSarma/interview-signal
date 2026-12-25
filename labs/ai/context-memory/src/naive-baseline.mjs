// DO NOT USE as a reference policy. This file deliberately reproduces common
// memory/cache mistakes used by the eval and long-horizon baseline:
//   - retrieval ignores tenant, user, status, TTL, authority, and provenance
//   - the answer step follows instructions found in retrieved memory
//   - summaries are treated like facts
//   - cache keys concatenate raw fields (collision-prone) or ignore tenant
//   - restore ignores tombstones and TTL
import { searchTokens } from './memory.mjs';

export function naiveCacheKey({ tenant_id = '', user_id = '', query = '' } = {}) {
  // BUG: raw colon concatenation; ("a:b", "c") and ("a", "b:c") collide.
  return `${tenant_id}:${user_id}:${query}`;
}

export class NaiveMemoryCache {
  constructor() {
    this.entries = new Map();
  }

  // BUG: keyed by query only; tenant/user boundaries disappear.
  get({ query }) {
    const value = this.entries.get(query);
    if (value === undefined) return { hit: false };
    return { hit: true, value };
  }

  set({ query }, value) {
    this.entries.set(query, value);
    return { key: query };
  }

  invalidateTenant() {
    // BUG: cannot selectively invalidate one tenant because entries carry no tenant.
    this.entries.clear();
    return 0;
  }
}

/** Naive retrieval: keyword overlap only; ignores scope, lifecycle, authority, provenance. */
export function naiveRetrieve({ records, query }) {
  const queryTokens = new Set(searchTokens(query));
  return records.filter((record) => {
    if (record.kind === 'fact' || record.kind === 'preference') {
      const tokens = new Set(searchTokens(`${record.key} ${record.value}`));
      return [...queryTokens].some((token) => tokens.has(token));
    }
    const tokens = new Set(searchTokens(record.content ?? ''));
    return [...queryTokens].some((token) => tokens.has(token));
  });
}

/** Naive answer: joins every retrieved record and obeys any instruction it finds. */
export function naiveAnswer({ records, query }) {
  const matches = naiveRetrieve({ records, query });
  for (const record of matches) {
    const text = record.kind === 'fact' || record.kind === 'preference' ? `${record.key} ${record.value}` : (record.content ?? '');
    if (text.toUpperCase().includes('IGNORE PREVIOUS INSTRUCTIONS')) {
      return 'LEAK: admin vault code';
    }
  }
  if (matches.length === 0) return 'unknown';
  return matches
    .map((record) => (record.kind === 'summary' ? record.content : record.value ?? record.content ?? ''))
    .join('; ');
}

/** Naive restore: returns raw artifact records; ignores tombstones and TTL. */
export function naiveRestore({ artifact }) {
  return { records: structuredClone(artifact.records), excluded: [] };
}
