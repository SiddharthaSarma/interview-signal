// Checkpoint/backup artifacts are plain JSON record snapshots in this lab. The
// important lesson is that deletion/TTL must reach every copy: a tombstone ledger
// prevents logical resurrection, and a purge rewrites artifacts so raw content is not
// left at rest. Production object stores/immutable backups need retention policies,
// crypto-shredding, or copy-on-delete designs; see the README's residual limitations.
function clone(value) {
  return structuredClone(value);
}

export class ArtifactStore {
  constructor({ clock = () => 0 } = {}) {
    this.clock = clock;
    this.artifacts = new Map(); // artifact_id -> {artifact_id, kind, label, created_at, records}
    this.artifactOrder = [];
    this.tombstones = new Map(); // memory_id -> {memory_id, tenant_id, user_id, reason, at}
    this.counters = { checkpoint: 0, backup: 0 };
    this.purgeLog = [];
    this.restoreLog = [];
  }

  _create(kind, label, records, now) {
    if (typeof label !== 'string' || label.length === 0) throw new TypeError('label must be a non-empty string');
    if (!Array.isArray(records)) throw new TypeError('records must be an array');
    const at = now ?? this.clock();
    this.counters[kind] += 1;
    const artifact_id = `${kind === 'backup' ? 'backup' : 'snap'}_${String(this.counters[kind]).padStart(4, '0')}`;
    // Artifact creation is tombstone/TTL-aware: records already disposed at creation
    // are not copied into a new checkpoint/backup. Pre-existing artifacts that hold raw
    // content still require purgeDisposed after a later deletion or TTL expiry.
    const disposed = this.disposedMap(records, { now: at });
    const kept = [];
    const excluded = [];
    for (const record of records) {
      const reason = disposed.get(record?.memory_id);
      if (reason) excluded.push({ memory_id: record.memory_id, reason });
      else kept.push(clone(record));
    }
    const artifact = {
      artifact_id,
      kind,
      label,
      created_at: at,
      records: kept,
      excluded_at_creation: excluded,
    };
    this.artifacts.set(artifact_id, artifact);
    this.artifactOrder.push(artifact_id);
    return clone(artifact);
  }

  createCheckpoint({ label = 'checkpoint', records, now = null } = {}) {
    return this._create('checkpoint', label, records, now ?? this.clock());
  }

  createBackup({ label = 'backup', records, now = null } = {}) {
    return this._create('backup', label, records, now ?? this.clock());
  }

  getArtifact(artifactId) {
    const artifact = this.artifacts.get(artifactId);
    return artifact ? clone(artifact) : null;
  }

  listArtifacts() {
    return this.artifactOrder.map((id) => {
      const artifact = this.artifacts.get(id);
      return {
        artifact_id: artifact.artifact_id,
        kind: artifact.kind,
        label: artifact.label,
        created_at: artifact.created_at,
        record_count: artifact.records.length,
        purged_at: artifact.purged_at ?? null,
      };
    });
  }

  recordDeletion({ memory_id, tenant_id = null, user_id = null, reason = 'deleted', at = null } = {}) {
    if (typeof memory_id !== 'string' || memory_id.length === 0) throw new TypeError('memory_id required');
    if (this.tombstones.has(memory_id)) return { recorded: false, existing: clone(this.tombstones.get(memory_id)) };
    const entry = { memory_id, tenant_id, user_id, reason, at: at ?? this.clock() };
    this.tombstones.set(memory_id, entry);
    return { recorded: true, entry: clone(entry) };
  }

  isTombstoned(memoryId) {
    return this.tombstones.has(memoryId);
  }

  /**
   * Compute why records in one artifact are disposed at `now`:
   * - the record's own tombstone (deletion, user erasure, TTL sweep)
   * - its TTL has elapsed at `now`
   * - a derived summary whose source ids include any disposed record (including a
   *   source that is merely TTL-expired but not yet tombstoned)
   * Returns a Map<memory_id, reason>.
   */
  disposedMap(records, { now, tombstones = this.tombstones } = {}) {
    const reasons = new Map();
    for (const record of records) {
      if (!record || typeof record !== 'object') continue;
      if (tombstones.has(record.memory_id)) {
        reasons.set(record.memory_id, tombstones.get(record.memory_id).reason ?? 'tombstoned');
      } else if (record.expires_at !== null && record.expires_at !== undefined && record.expires_at <= now) {
        reasons.set(record.memory_id, 'ttl_expired');
      }
    }
    let changed = true;
    let guard = 0;
    while (changed && guard < 100) {
      changed = false;
      guard += 1;
      for (const record of records) {
        if (!record || record.kind !== 'summary' || reasons.has(record.memory_id)) continue;
        const sources = Array.isArray(record.source_memory_ids) ? record.source_memory_ids : [];
        const disposedSource = sources.find((id) => reasons.has(id));
        if (disposedSource === undefined) continue;
        reasons.set(
          record.memory_id,
          tombstones.has(disposedSource) ? 'source_tombstoned' : 'source_expired',
        );
        changed = true;
      }
    }
    return reasons;
  }

  /** Single-record convenience check (own tombstone/expiry only, no record context). */
  disposedReason(record, { now, tombstones = this.tombstones } = {}) {
    if (!record || typeof record !== 'object') return 'invalid_record';
    if (tombstones.has(record.memory_id)) return tombstones.get(record.memory_id).reason ?? 'tombstoned';
    if (record.expires_at !== null && record.expires_at !== undefined && record.expires_at <= now) {
      return 'ttl_expired';
    }
    return null;
  }

  /**
   * Logical restore. Applies the tombstone ledger, the TTL clock, and summary-source
   * cascades, so even an un-purged backup cannot resurrect deleted/expired records
   * through the supported restore path. (Raw bytes still contain them until
   * purgeDisposed rewrites artifacts.)
   */
  restore(artifactId, { now = null } = {}) {
    const at = now ?? this.clock();
    const artifact = this.artifacts.get(artifactId);
    if (!artifact) throw new Error(`unknown_artifact:${artifactId}`);
    const disposed = this.disposedMap(artifact.records, { now: at });
    const excluded = [];
    const records = [];
    for (const record of artifact.records) {
      const reason = disposed.get(record.memory_id);
      if (reason) excluded.push({ memory_id: record.memory_id, reason });
      else records.push(clone(record));
    }
    const result = {
      artifact_id: artifact.artifact_id,
      kind: artifact.kind,
      label: artifact.label,
      restored_at: at,
      records,
      excluded,
    };
    this.restoreLog.push({ artifact_id: artifact.artifact_id, at, restored: records.length, excluded: excluded.length });
    return result;
  }

  /**
   * Rewrite every artifact to remove disposed records. This is the at-rest step:
   * tombstones prevent logical restore, but only a purge removes the raw content from
   * checkpoints/backups created before the deletion/TTL elapsed.
   */
  purgeDisposed({ now = null } = {}) {
    const at = now ?? this.clock();
    let artifactsScanned = 0;
    let artifactsRewritten = 0;
    const removed = [];
    for (const artifactId of this.artifactOrder) {
      const artifact = this.artifacts.get(artifactId);
      artifactsScanned += 1;
      const kept = [];
      let changed = false;
      const disposed = this.disposedMap(artifact.records, { now: at });
      for (const record of artifact.records) {
        const reason = disposed.get(record.memory_id);
        if (reason) {
          changed = true;
          removed.push({ artifact_id: artifactId, memory_id: record.memory_id, reason });
        } else {
          kept.push(record);
        }
      }
      if (changed) {
        artifact.records = kept;
        artifact.purged_at = at;
        artifactsRewritten += 1;
      }
    }
    const entry = {
      purged_at: at,
      artifacts_scanned: artifactsScanned,
      artifacts_rewritten: artifactsRewritten,
      records_removed: removed.length,
      removed,
    };
    this.purgeLog.push(entry);
    return entry;
  }

  /** Serialized at-rest view used to prove disposed content is gone after purge. */
  serialize() {
    return JSON.stringify({
      schema_version: 'artifact-store-v1',
      artifacts: this.artifactOrder.map((id) => this.artifacts.get(id)),
      tombstones: [...this.tombstones.values()],
    });
  }
}
