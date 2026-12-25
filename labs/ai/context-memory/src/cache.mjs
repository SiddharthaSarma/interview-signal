import { createHash } from 'node:crypto';

// Tenant/cache-key isolation. Cache keys are built from an explicit field list with
// field names and UTF-8 byte lengths, then hashed. Concatenating raw values (even with
// ':' separators) lets ("a:b", "c") and ("a", "b:c") collide; length prefixes make
// every field boundary unambiguous.
function encodePart(field, value) {
  if (typeof value !== 'string') throw new TypeError(`cache key field ${field} must be a string`);
  return `${field.length}:${field}=${Buffer.byteLength(value, 'utf8')}:${value}`;
}

export function cacheKey({
  tenant_id,
  user_id,
  namespaces,
  prompt_version = 'v1',
  memory_version = 0,
  query,
} = {}) {
  if (typeof tenant_id !== 'string' || tenant_id.length === 0) throw new TypeError('tenant_id required');
  if (typeof user_id !== 'string' || user_id.length === 0) throw new TypeError('user_id required');
  if (typeof namespaces !== 'string' || namespaces.length === 0) throw new TypeError('namespaces required');
  if (typeof prompt_version !== 'string' || prompt_version.length === 0) throw new TypeError('prompt_version required');
  if (!Number.isInteger(memory_version) || memory_version < 0) throw new RangeError('memory_version must be a non-negative integer');
  if (typeof query !== 'string') throw new TypeError('query must be a string');
  const encoded = [
    encodePart('cache-key-v1', '1'),
    encodePart('tenant_id', tenant_id),
    encodePart('user_id', user_id),
    encodePart('namespaces', namespaces),
    encodePart('prompt_version', prompt_version),
    encodePart('memory_version', String(memory_version)),
    encodePart('query', query),
  ].join('|');
  return `ck1_${createHash('sha256').update(encoded, 'utf8').digest('hex')}`;
}

/**
 * Answer cache scoped by the full key (tenant + user + namespace + prompt version +
 * memory version + query). `memory_version` must come from the MemoryStore so any
 * supersession/deletion/TTL change misses instead of serving stale answers.
 */
export class MemoryCache {
  constructor({ clock = () => 0, maxEntries = 1_000 } = {}) {
    if (!Number.isInteger(maxEntries) || maxEntries < 1) throw new RangeError('maxEntries must be positive');
    this.clock = clock;
    this.maxEntries = maxEntries;
    this.entries = new Map();
    this.hits = 0;
    this.misses = 0;
    this.sets = 0;
    this.evictions = 0;
  }

  _key(params) {
    return cacheKey(params);
  }

  get(params) {
    const key = this._key(params);
    const entry = this.entries.get(key);
    if (!entry) {
      this.misses += 1;
      return { hit: false, key };
    }
    this.hits += 1;
    return { hit: true, key, value: entry.value, stored_at: entry.stored_at, tenant_id: entry.tenant_id, user_id: entry.user_id };
  }

  set(params, value, { now = null } = {}) {
    const key = this._key(params);
    if (this.entries.has(key)) this.entries.delete(key);
    this.entries.set(key, {
      key,
      value,
      stored_at: now ?? this.clock(),
      tenant_id: params.tenant_id,
      user_id: params.user_id,
      namespaces: params.namespaces,
    });
    this.sets += 1;
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next().value;
      this.entries.delete(oldest);
      this.evictions += 1;
    }
    return { key };
  }

  /** Drop every cached answer for a tenant (e.g., policy/tenant-wide invalidation). */
  invalidateTenant(tenantId) {
    let removed = 0;
    for (const [key, entry] of this.entries) {
      if (entry.tenant_id === tenantId) {
        this.entries.delete(key);
        removed += 1;
      }
    }
    return removed;
  }

  /** Drop every cached answer for one user within a tenant. */
  invalidateUser(tenantId, userId) {
    let removed = 0;
    for (const [key, entry] of this.entries) {
      if (entry.tenant_id === tenantId && entry.user_id === userId) {
        this.entries.delete(key);
        removed += 1;
      }
    }
    return removed;
  }

  clear() {
    const size = this.entries.size;
    this.entries.clear();
    return size;
  }
}
