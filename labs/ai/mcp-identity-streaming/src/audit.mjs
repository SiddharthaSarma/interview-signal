// In-memory audit trail shared by the simulated OAuth server, MCP endpoint,
// MCP server, host and downstream API. Entries carry subject + actor metadata
// and are designed to be safe to log: no raw tokens, secrets or sensitive values.
import { deepFreeze } from './util.mjs';

const SENSITIVE_KEY = /^(authorization|access[_-]?token|refresh[_-]?token|id[_-]?token|client[_-]?secret|secret|password|passcode|api[_-]?key|code[_-]?verifier|token)$/i;

function scrub(value, depth = 0) {
  if (depth > 6 || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((v) => scrub(v, depth + 1));
  const out = {};
  for (const [key, v] of Object.entries(value)) {
    out[key] = SENSITIVE_KEY.test(key) ? '[redacted]' : scrub(v, depth + 1);
  }
  return out;
}

export class AuditLog {
  constructor({ clock = null } = {}) {
    this.clock = clock;
    this.entries = [];
    this._seq = 0;
  }

  record(entry) {
    const safe = scrub(entry);
    const record = deepFreeze({ seq: ++this._seq, at: this.clock ? this.clock.now() : null, ...safe });
    this.entries.push(record);
    return record;
  }

  where(predicate) {
    return this.entries.filter(predicate);
  }

  byEvent(event, source = null) {
    return this.entries.filter((e) => e.event === event && (source === null || e.source === source));
  }

  toJSON() {
    return this.entries;
  }

  toJsonLines() {
    return this.entries.map((e) => JSON.stringify(e)).join('\n');
  }
}
