// Compile cache and single-flight compilation.
//
// Cache identity is (canonical schema, tokenizer/vocabulary hash, compiler
// version). Real engines also include grammar options and model-family adapter
// in the key; the toy key has the same shape. Cache errors are cached too so a
// malformed/unsupported schema does not burn compile CPU on every request.
// Entries are LRU-bounded. Single-flight means concurrent requests for the same
// uncached key share one compile; negative entries are also single-flighted.
import { createHash } from 'node:crypto';

/**
 * Canonical JSON for cache keys: sort *keyword* keys recursively, preserve
 * `properties` declaration order (it affects the accepted key order) and sort
 * `required` (a set-like constraint). Whitespace and keyword order therefore do
 * not split the cache, while semantics-affecting property order is kept.
 */
export function canonicalizeSchemaForCache(value) {
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalizeSchemaForCache(item)).join(',')}]`;
  }
  if (value !== null && typeof value === 'object') {
    const keys = Object.keys(value).sort((a, b) => {
      if (a === 'properties') return -1;
      if (b === 'properties') return 1;
      return a < b ? -1 : a > b ? 1 : 0;
    });
    const parts = [];
    for (const key of keys) {
      let child = value[key];
      if (key === 'required' && Array.isArray(child)) child = [...child].sort();
      if (key === 'properties' && child !== null && typeof child === 'object' && !Array.isArray(child)) {
        // Property declaration order is semantic (it fixes the emitted key order),
        // so preserve it while canonicalizing each property's schema keywords.
        const propParts = Object.entries(child).map(
          ([name, propSchema]) => `${JSON.stringify(name)}:${canonicalizeSchemaForCache(propSchema)}`
        );
        parts.push(`${JSON.stringify(key)}:{${propParts.join(',')}}`);
        continue;
      }
      parts.push(`${JSON.stringify(key)}:${canonicalizeSchemaForCache(child)}`);
    }
    return `{${parts.join(',')}}`;
  }
  return JSON.stringify(value);
}

export function makeCacheKey({ schema, tokenizer, compilerVersion }) {
  const canonical = canonicalizeSchemaForCache(schema);
  const digest = createHash('sha256')
    .update(`${canonical}|${tokenizer.hash}|${compilerVersion}`, 'utf8')
    .digest('hex');
  return digest.slice(0, 24);
}

export class CompileCache {
  /**
   * @param {{capacity?:number, compileFn:Function}} options
   * compileFn({schema, schemaId, tokenizer, compilerVersion, limits}) may be sync or async.
   */
  constructor({ capacity = 8, compileFn }) {
    if (!Number.isInteger(capacity) || capacity < 1) throw new Error('cache capacity must be a positive integer');
    if (typeof compileFn !== 'function') throw new Error('compileFn is required');
    this.capacity = capacity;
    this.compileFn = compileFn;
    this.map = new Map(); // key -> entry (LRU order: oldest first)
    this.inflight = new Map(); // key -> Promise<entry>
    this.stats = {
      lookups: 0,
      hits: 0,
      misses: 0,
      errorHits: 0,
      joined: 0,
      compiles: 0,
      compileErrors: 0,
      evictions: 0,
      puts: 0
    };
  }

  get size() {
    return this.map.size;
  }

  /** Simulated/synchronous lookup: counts a hit or miss, touches LRU on hit. */
  lookup(key) {
    this.stats.lookups++;
    const entry = this.map.get(key);
    if (entry === undefined) {
      this.stats.misses++;
      return { hit: false, entry: undefined };
    }
    this.stats.hits++;
    if (!entry.ok) this.stats.errorHits++;
    this.map.delete(key);
    this.map.set(key, entry);
    return { hit: true, entry };
  }

  /** Store an entry (used by the simulated compile queue and warm-up). */
  put(key, entry) {
    this.stats.puts++;
    if (this.map.has(key)) {
      this.map.delete(key);
    } else if (this.map.size >= this.capacity) {
      const oldest = this.map.keys().next().value;
      this.map.delete(oldest);
      this.stats.evictions++;
    }
    this.map.set(key, entry);
  }

  /** Read without touching stats (for tests/diagnostics). */
  peek(key) {
    return this.map.get(key);
  }

  /**
   * Production-shaped async path with single-flight compilation. Concurrent
   * callers for the same uncached key share one compile call and one result.
   * Returns {key, entry, cacheHit, compiled, joined}.
   */
  async getOrCompile({ schema, schemaId, tokenizer, compilerVersion, limits }) {
    const key = makeCacheKey({ schema, tokenizer, compilerVersion });
    const existing = this.map.get(key);
    if (existing !== undefined) {
      this.stats.lookups++;
      this.stats.hits++;
      if (!existing.ok) this.stats.errorHits++;
      this.map.delete(key);
      this.map.set(key, existing);
      return { key, entry: existing, cacheHit: true, compiled: false, joined: false };
    }
    if (this.inflight.has(key)) {
      this.stats.joined++;
      const entry = await this.inflight.get(key);
      return { key, entry, cacheHit: false, compiled: false, joined: true };
    }
    this.stats.lookups++;
    this.stats.misses++;
    this.stats.compiles++;
    const promise = (async () => {
      let entry;
      try {
        const artifact = await this.compileFn({ schema, schemaId, tokenizer, compilerVersion, limits });
        entry = { ok: true, artifact };
      } catch (error) {
        this.stats.compileErrors++;
        entry = {
          ok: false,
          error: { code: error.code ?? 'E_COMPILE', message: error.message, path: error.path ?? '$' }
        };
      }
      this.put(key, entry);
      this.inflight.delete(key);
      return entry;
    })();
    this.inflight.set(key, promise);
    const entry = await promise;
    return { key, entry, cacheHit: false, compiled: true, joined: false };
  }
}
