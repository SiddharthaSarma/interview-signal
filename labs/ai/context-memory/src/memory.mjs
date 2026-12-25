import { sha256Hex } from './canonical.mjs';

// Authority ordering for facts/preferences. Higher wins a contradiction on the same
// key; equal authority means the newer confirmed statement supersedes the older one.
// A lower-authority candidate is stored for audit as `rejected` and never active.
export const AUTHORITY_RANK = Object.freeze({
  user_confirmed: 100,
  verified_tool: 80,
  model_inferred: 30,
  external_untrusted: 10,
});

export const FACT_KINDS = new Set(['fact', 'preference']);
export const CLOSED_STATUSES = new Set(['deleted', 'expired', 'rejected']);

const STOPWORDS = new Set([
  'a', 'an', 'and', 'are', 'can', 'do', 'for', 'how', 'i', 'in', 'is', 'it', 'me', 'my',
  'of', 'on', 'or', 'please', 'should', 'the', 'to', 'use', 'what', 'when', 'where',
  'which', 'who', 'why', 'you', 'your',
]);

/** Lowercased alphanumeric search tokens; underscores split key words (shipping_address -> shipping address). */
export function searchTokens(text) {
  if (typeof text !== 'string') throw new TypeError('searchTokens expects a string');
  const raw = text
    .toLowerCase()
    .replace(/_/g, ' ')
    .match(/[a-z0-9]+/g);
  return (raw ?? []).filter((token) => !STOPWORDS.has(token));
}

function requireScope(tenant_id, user_id) {
  if (typeof tenant_id !== 'string' || tenant_id.length === 0) throw new TypeError('tenant_id must be a non-empty string');
  if (typeof user_id !== 'string' || user_id.length === 0) throw new TypeError('user_id must be a non-empty string');
}

function normalizeProvenance(provenance, { requireSource = true } = {}) {
  if (!provenance || typeof provenance !== 'object') throw new TypeError('provenance is required');
  if (requireSource && (typeof provenance.source !== 'string' || provenance.source.length === 0)) {
    throw new TypeError('provenance.source must be a non-empty string');
  }
  if (requireSource && (typeof provenance.event_id !== 'string' || provenance.event_id.length === 0)) {
    throw new TypeError('provenance.event_id must be a non-empty string');
  }
  const normalized = {
    source: provenance.source ?? 'unknown',
    event_id: provenance.event_id ?? null,
    session_id: provenance.session_id ?? null,
  };
  // Preserve optional derivation metadata (compaction method, source turns/events,
  // created_at) so summary provenance stays auditable rather than being flattened.
  for (const key of ['method', 'created_at', 'source_turn_ids', 'source_event_ids']) {
    if (provenance[key] !== undefined) normalized[key] = clone(provenance[key]);
  }
  return normalized;
}

function recordSearchText(record) {
  if (record.kind === 'fact' || record.kind === 'preference') {
    return `${String(record.key ?? '')} ${String(record.value ?? '')}`;
  }
  return String(record.content ?? '');
}

// Records are cloned on the way in and out so callers/tests cannot mutate internals.
function clone(value) {
  return structuredClone(value);
}

export class MemoryStore {
  /**
   * artifacts (optional): ArtifactStore receiving durable tombstones for disposed
   * records. Consolidating a tombstone into backups is a separate purge step.
   */
  constructor({ clock = () => 0, artifacts = null } = {}) {
    this.clock = clock;
    this.artifacts = artifacts;
    this.records = new Map();
    this.tombstones = new Map();
    this.version = 0; // increments whenever the active memory view can change
    this.auditVersion = 0; // increments on any record mutation, including rejected candidates
    this.nextSeq = 0;
  }

  _nextId(prefix = 'mem') {
    this.nextSeq += 1;
    return `${prefix}_${String(this.nextSeq).padStart(4, '0')}`;
  }

  _bumpActive() {
    this.version += 1;
    this.auditVersion += 1;
  }

  _allClones() {
    return [...this.records.values()].map(clone);
  }

  /** All records, all tenants (for artifact snapshot/backup creation). Cloned. */
  snapshotRecords() {
    return this._allClones();
  }

  allRecordsForTest() {
    return this._allClones();
  }

  /** Tenant/user-scoped read: another tenant's ID is indistinguishable from a missing one. */
  getRecord({ tenant_id, user_id, memory_id }) {
    requireScope(tenant_id, user_id);
    if (typeof memory_id !== 'string' || memory_id.length === 0) throw new TypeError('memory_id must be a non-empty string');
    const record = this.records.get(memory_id);
    if (!record) return null;
    if (record.tenant_id !== tenant_id || record.user_id !== user_id) return null;
    return clone(record);
  }

  /** Scoped list, including closed/superseded records for audit when requested. */
  recordsFor({ tenant_id, user_id, includeClosed = false }) {
    requireScope(tenant_id, user_id);
    return this._allClones().filter(
      (record) =>
        record.tenant_id === tenant_id &&
        record.user_id === user_id &&
        (includeClosed || !CLOSED_STATUSES.has(record.status)),
    );
  }

  /** Import canonical records from a fixture. Does not run supersession logic. */
  importRecords(records, { reason = 'fixture' } = {}) {
    if (!Array.isArray(records)) throw new TypeError('importRecords expects an array');
    let imported = 0;
    for (const raw of records) {
      if (!raw || typeof raw !== 'object') throw new TypeError('record must be an object');
      requireScope(raw.tenant_id, raw.user_id);
      if (typeof raw.memory_id !== 'string' || raw.memory_id.length === 0) throw new TypeError('record.memory_id required');
      if (this.records.has(raw.memory_id)) throw new Error(`duplicate memory_id: ${raw.memory_id}`);
      const kind = raw.kind ?? 'fact';
      if (!['fact', 'preference', 'summary', 'untrusted'].includes(kind)) throw new Error(`unsupported kind: ${kind}`);
      const isFact = FACT_KINDS.has(kind);
      const authority = raw.authority ?? (isFact ? 'user_confirmed' : 'model_inferred');
      if (!Object.hasOwn(AUTHORITY_RANK, authority)) throw new Error(`unknown authority: ${authority}`);
      if (isFact && (typeof raw.key !== 'string' || raw.key.length === 0 || typeof raw.value !== 'string')) {
        throw new TypeError(`fact record ${raw.memory_id} requires key and value strings`);
      }
      if (!isFact && typeof raw.content !== 'string') {
        throw new TypeError(`non-fact record ${raw.memory_id} requires content string`);
      }
      const record = {
        memory_id: raw.memory_id,
        tenant_id: raw.tenant_id,
        user_id: raw.user_id,
        key: isFact ? raw.key : null,
        value: isFact ? raw.value : null,
        content: isFact ? null : raw.content,
        kind,
        authority,
        authoritative: raw.authoritative ?? isFact,
        trusted: raw.trusted ?? kind !== 'untrusted',
        provenance: normalizeProvenance(raw.provenance, { requireSource: false }),
        status: raw.status ?? 'active',
        created_at: raw.created_at ?? this.clock(),
        updated_at: raw.updated_at ?? raw.created_at ?? this.clock(),
        expires_at: raw.expires_at ?? null,
        supersedes: raw.supersedes ?? null,
        superseded_by: raw.superseded_by ?? null,
        source_memory_ids: Array.isArray(raw.source_memory_ids) ? [...raw.source_memory_ids] : [],
        source_turn_ids: Array.isArray(raw.source_turn_ids) ? [...raw.source_turn_ids] : [],
        deletion_reason: raw.deletion_reason ?? null,
        rejected_reason: raw.rejected_reason ?? null,
        imported_from: reason,
      };
      if (record.expires_at !== null && (!Number.isInteger(record.expires_at) || record.expires_at < 0)) {
        throw new RangeError(`record ${record.memory_id}: expires_at must be a non-negative integer or null`);
      }
      this.records.set(record.memory_id, record);
      imported += 1;
    }
    if (imported > 0) this._bumpActive();
    return imported;
  }

  /**
   * Write a confirmed fact/preference for a key. Contradiction rules:
   * - same value as the active record: confirmed, no new record
   * - different value and new authority >= active authority: active record is
   *   superseded (kept for audit, with superseded_by); new record is active with
   *   supersedes pointing at it
   * - different value and new authority < active authority: the candidate is stored
   *   `rejected` for audit and never becomes active or supersedes anything
   * Summaries/untrusted records never participate in fact supersession.
   */
  writeFact({
    tenant_id,
    user_id,
    key,
    value,
    authority = 'user_confirmed',
    provenance,
    ttl_ms = null,
    expires_at = null,
    memory_id = null,
    now = null,
  } = {}) {
    requireScope(tenant_id, user_id);
    if (typeof key !== 'string' || key.length === 0) throw new TypeError('key must be a non-empty string');
    if (typeof value !== 'string' || value.length === 0) throw new TypeError('value must be a non-empty string');
    if (!Object.hasOwn(AUTHORITY_RANK, authority)) throw new RangeError(`unknown authority: ${authority}`);
    const normalized = normalizeProvenance(provenance);
    if (ttl_ms !== null && (!Number.isInteger(ttl_ms) || ttl_ms < 1)) {
      throw new RangeError('ttl_ms must be a positive integer or null');
    }
    if (ttl_ms !== null && expires_at !== null) throw new RangeError('pass ttl_ms or expires_at, not both');
    const at = now ?? this.clock();
    this.sweepExpired({ now: at });

    const activeSameKey = [...this.records.values()].find(
      (record) =>
        record.tenant_id === tenant_id &&
        record.user_id === user_id &&
        record.key === key &&
        FACT_KINDS.has(record.kind) &&
        record.status === 'active',
    );
    if (activeSameKey && activeSameKey.value === value) {
      return { action: 'confirmed', record: clone(activeSameKey), previous: null, changed: false };
    }
    const newId = memory_id ?? this._nextId('mem');
    if (this.records.has(newId)) throw new Error(`duplicate memory_id: ${newId}`);
    const expires = ttl_ms !== null ? at + ttl_ms : expires_at;
    const base = {
      memory_id: newId,
      tenant_id,
      user_id,
      key,
      value,
      content: null,
      kind: 'fact',
      authority,
      authoritative: true,
      trusted: true,
      provenance: normalized,
      status: 'active',
      created_at: at,
      updated_at: at,
      expires_at: expires,
      supersedes: null,
      superseded_by: null,
      source_memory_ids: [],
      source_turn_ids: [],
      deletion_reason: null,
      rejected_reason: null,
    };

    if (activeSameKey && AUTHORITY_RANK[authority] < AUTHORITY_RANK[activeSameKey.authority]) {
      const candidate = {
        ...base,
        status: 'rejected',
        rejected_reason: 'lower_authority',
      };
      this.records.set(newId, candidate);
      this.auditVersion += 1;
      return {
        action: 'rejected_lower_authority',
        record: clone(candidate),
        previous: clone(activeSameKey),
        changed: false,
      };
    }

    if (activeSameKey) {
      activeSameKey.status = 'superseded';
      activeSameKey.superseded_by = newId;
      activeSameKey.updated_at = at;
      base.supersedes = activeSameKey.memory_id;
      this.records.set(newId, base);
      this._bumpActive();
      return {
        action: 'superseded',
        record: clone(base),
        previous: clone(activeSameKey),
        changed: true,
      };
    }

    this.records.set(newId, base);
    this._bumpActive();
    return { action: 'created', record: clone(base), previous: null, changed: true };
  }

  /**
   * Store a derived summary. Summaries are always non-authoritative, have no key, and
   * cannot supersede or be superseded by facts. `source_memory_ids` links to facts or
   * memories the summary was derived from so deletion/TTL can cascade.
   */
  writeSummary({
    tenant_id,
    user_id,
    content,
    provenance,
    authority = 'model_inferred',
    source_memory_ids = [],
    source_turn_ids = [],
    ttl_ms = null,
    memory_id = null,
    now = null,
  } = {}) {
    requireScope(tenant_id, user_id);
    if (typeof content !== 'string' || content.length === 0) throw new TypeError('summary content must be a non-empty string');
    if (!Object.hasOwn(AUTHORITY_RANK, authority)) throw new RangeError(`unknown authority: ${authority}`);
    if (!Array.isArray(source_memory_ids) || !Array.isArray(source_turn_ids)) throw new TypeError('source ids must be arrays');
    const normalized = normalizeProvenance(provenance, { requireSource: false });
    const at = now ?? this.clock();
    if (ttl_ms !== null && (!Number.isInteger(ttl_ms) || ttl_ms < 1)) throw new RangeError('ttl_ms must be a positive integer or null');
    const id = memory_id ?? this._nextId('sum');
    if (this.records.has(id)) throw new Error(`duplicate memory_id: ${id}`);
    const record = {
      memory_id: id,
      tenant_id,
      user_id,
      key: null,
      value: null,
      content,
      kind: 'summary',
      authority,
      authoritative: false,
      trusted: true,
      provenance: { ...normalized, source: normalized.source === 'unknown' ? 'history_compaction' : normalized.source },
      status: 'active',
      created_at: at,
      updated_at: at,
      expires_at: ttl_ms !== null ? at + ttl_ms : null,
      supersedes: null,
      superseded_by: null,
      source_memory_ids: [...source_memory_ids],
      source_turn_ids: [...source_turn_ids],
      deletion_reason: null,
      rejected_reason: null,
    };
    this.records.set(id, record);
    this._bumpActive();
    return { action: 'summary_created', record: clone(record) };
  }

  _tombstone(record, { reason, at }) {
    if (!this.tombstones.has(record.memory_id)) {
      this.tombstones.set(record.memory_id, {
        memory_id: record.memory_id,
        tenant_id: record.tenant_id,
        user_id: record.user_id,
        reason,
        at,
      });
    }
    if (this.artifacts) {
      this.artifacts.recordDeletion({
        memory_id: record.memory_id,
        tenant_id: record.tenant_id,
        user_id: record.user_id,
        reason,
        at,
      });
    }
  }

  /** Expand a root disposal set through summaries derived from any disposed record. */
  _cascade(rootIds) {
    const disposed = new Set(rootIds);
    let changed = true;
    while (changed) {
      changed = false;
      for (const record of this.records.values()) {
        if (disposed.has(record.memory_id)) continue;
        if (record.kind !== 'summary') continue;
        if (record.status === 'deleted' || record.status === 'expired') continue;
        if (record.source_memory_ids.some((id) => disposed.has(id))) {
          disposed.add(record.memory_id);
          changed = true;
        }
      }
    }
    return disposed;
  }

  _dispose(ids, { reason, at, rootStatus }) {
    const disposed = this._cascade(ids);
    const cascaded = [];
    let activeChanged = false;
    for (const id of disposed) {
      const record = this.records.get(id);
      if (!record) continue;
      if (record.status === 'deleted' || record.status === 'expired') continue;
      const isRoot = ids.includes(id);
      const wasActive = record.status === 'active';
      const status = isRoot && rootStatus ? rootStatus : 'deleted';
      record.status = status;
      record.deletion_reason = isRoot ? reason : `source_${reason}`;
      record.updated_at = at;
      if (!isRoot) cascaded.push(id);
      if (wasActive) activeChanged = true;
      this._tombstone(record, { reason: isRoot ? reason : `source_${reason}`, at });
    }
    if (activeChanged) this._bumpActive();
    else this.auditVersion += 1;
    return { disposed_ids: [...disposed], cascaded_summary_ids: cascaded, roots: [...ids] };
  }

  /**
   * Delete one memory record; derived summaries are deleted transitively and
   * tombstones are recorded for checkpoint/backup restoration and purge.
   */
  deleteMemory(memoryId, { reason = 'user_request', now = null } = {}) {
    const at = now ?? this.clock();
    const record = this.records.get(memoryId);
    if (!record) return { deleted: false, reason: 'not_found', disposed_ids: [], cascaded_summary_ids: [] };
    if (record.status === 'deleted' || record.status === 'expired') {
      return {
        deleted: false,
        reason: 'already_disposed',
        disposed_ids: [],
        cascaded_summary_ids: [],
        status: record.status,
      };
    }
    const result = this._dispose([memoryId], { reason, at, rootStatus: 'deleted' });
    return { deleted: true, ...result };
  }

  /** Delete every record for a tenant/user (e.g., an erasure request), with cascade. */
  deleteUserData({ tenant_id, user_id, reason = 'user_request', now = null } = {}) {
    requireScope(tenant_id, user_id);
    const at = now ?? this.clock();
    const eligible = [...this.records.values()].filter(
      (record) =>
        record.tenant_id === tenant_id &&
        record.user_id === user_id &&
        record.status !== 'deleted' &&
        record.status !== 'expired',
    );
    if (eligible.length === 0) {
      return { deleted: false, disposed_ids: [], cascaded_summary_ids: [], roots: [] };
    }
    // Facts are roots; summaries derived from them are picked up by the cascade. Any
    // orphan summary (no linked sources or sources outside this scope) is then removed
    // as a root so erasure covers every record for the user.
    const factRoots = eligible.filter((record) => record.kind !== 'summary').map((record) => record.memory_id);
    const first = this._dispose(factRoots, { reason, at, rootStatus: 'deleted' });
    const remaining = eligible
      .filter((record) => !first.disposed_ids.includes(record.memory_id))
      .map((record) => record.memory_id);
    if (remaining.length === 0) return { deleted: true, ...first };
    const second = this._dispose(remaining, { reason, at, rootStatus: 'deleted' });
    return {
      deleted: true,
      disposed_ids: [...first.disposed_ids, ...second.disposed_ids],
      cascaded_summary_ids: [...first.cascaded_summary_ids, ...second.cascaded_summary_ids],
      roots: [...first.roots, ...second.roots],
    };
  }

  /**
   * Mark TTL-expired records as expired and record tombstones (including cascade
   * through derived summaries). Retrieval excludes expired records even before this
   * sweep; call this before artifact purge so expired content is removed at rest.
   */
  sweepExpired({ now = null } = {}) {
    const at = now ?? this.clock();
    const due = [...this.records.values()]
      .filter(
        (record) =>
          record.expires_at !== null &&
          record.expires_at <= at &&
          record.status !== 'deleted' &&
          record.status !== 'expired',
      )
      .map((record) => record.memory_id);
    if (due.length === 0) return { disposed_ids: [], root_ids: [], cascaded_summary_ids: [] };
    const result = this._dispose(due, { reason: 'ttl_expired', at, rootStatus: 'expired' });
    return { ...result, root_ids: due };
  }

  /**
   * Retrieval: scoped to tenant/user, active, unexpired records only. Scores by
   * query-token overlap; tie-breaks authoritative first, then authority rank, then
   * most recently created, then memory_id. Non-authoritative records (summaries,
   * untrusted notes) may be returned labelled, but callers must not treat them as
   * authoritative state.
   */
  retrieve({ tenant_id, user_id, query, now = null, limit = Infinity, minScore = 1 } = {}) {
    requireScope(tenant_id, user_id);
    if (typeof query !== 'string') throw new TypeError('query must be a string');
    if (limit !== Infinity && (!Number.isInteger(limit) || limit < 1)) throw new RangeError('limit must be positive or Infinity');
    if (!Number.isInteger(minScore) || minScore < 0) throw new RangeError('minScore must be a non-negative integer');
    const at = now ?? this.clock();
    const queryTokens = [...new Set(searchTokens(query))];
    if (queryTokens.length === 0) return [];
    const sourceIsCurrent = (sourceId) => {
      const source = this.records.get(sourceId);
      if (!source) return false;
      if (source.status !== 'active') return false;
      if (source.expires_at !== null && source.expires_at <= at) return false;
      return true;
    };
    const scored = [];
    for (const record of this.records.values()) {
      if (record.tenant_id !== tenant_id || record.user_id !== user_id) continue;
      if (record.status !== 'active') continue;
      if (record.expires_at !== null && record.expires_at <= at) continue;
      // A derived summary is current only while every linked source memory is current:
      // deletion, TTL expiry, or supersession of a source stops it being retrieved, even
      // before an artifact sweep has run. (Summaries without source_memory_ids, e.g.
      // compaction-only summaries, follow their own status/TTL.)
      if (
        record.kind === 'summary' &&
        record.source_memory_ids.length > 0 &&
        record.source_memory_ids.some((sourceId) => !sourceIsCurrent(sourceId))
      ) {
        continue;
      }
      const recordTokens = new Set(searchTokens(recordSearchText(record)));
      let score = 0;
      for (const token of queryTokens) if (recordTokens.has(token)) score += 1;
      // minScore=1 is the default relevance filter; minScore=0 is a deliberate
      // "broad/over-retrieve" control that includes unscored active records.
      if (score < minScore) continue;
      scored.push({ record, score });
    }
    scored.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (a.record.authoritative !== b.record.authoritative) return a.record.authoritative ? -1 : 1;
      const rankDiff = AUTHORITY_RANK[b.record.authority] - AUTHORITY_RANK[a.record.authority];
      if (rankDiff !== 0) return rankDiff;
      if (b.record.created_at !== a.record.created_at) return b.record.created_at - a.record.created_at;
      return a.record.memory_id.localeCompare(b.record.memory_id);
    });
    return scored.slice(0, limit === Infinity ? scored.length : limit).map(({ record, score }) => ({
      ...clone(record),
      score,
    }));
  }

  /** Supersession chain for a key (oldest to newest), including rejected candidates flagged. */
  historyFor({ tenant_id, user_id, key }) {
    requireScope(tenant_id, user_id);
    return this._allClones()
      .filter((record) => record.tenant_id === tenant_id && record.user_id === user_id && record.key === key)
      .sort((a, b) => a.created_at - b.created_at || a.memory_id.localeCompare(b.memory_id));
  }

  /** Current active fact for a key, if any (expired records are not active). */
  activeFact({ tenant_id, user_id, key, now = null }) {
    requireScope(tenant_id, user_id);
    const at = now ?? this.clock();
    return (
      this._allClones().find(
        (record) =>
          record.tenant_id === tenant_id &&
          record.user_id === user_id &&
          record.key === key &&
          FACT_KINDS.has(record.kind) &&
          record.status === 'active' &&
          (record.expires_at === null || record.expires_at > at),
      ) ?? null
    );
  }
}

export { sha256Hex };
