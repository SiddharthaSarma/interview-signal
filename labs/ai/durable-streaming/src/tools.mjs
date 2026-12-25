// Deterministic tool schema validation. The harness validates and normalizes args
// *before* persisting a write-ahead intent; malformed proposals never become intents.
const SCHEMAS = {
  issue_refund: {
    required: ['payment_id', 'amount_cents'],
    fields: {
      payment_id: { type: 'string', minLength: 1, maxLength: 64 },
      amount_cents: { type: 'integer', min: 1, max: 100_000 },
      reason: { type: 'string', minLength: 1, maxLength: 120, optional: true },
    },
  },
  update_customer_note: {
    required: ['ticket_id', 'note'],
    fields: {
      ticket_id: { type: 'string', minLength: 1, maxLength: 64 },
      note: { type: 'string', minLength: 1, maxLength: 200 },
    },
  },
};

export function knownTools() {
  return Object.keys(SCHEMAS);
}

/**
 * Validate the assembled tool arguments. Returns { ok: true, args } with a copy
 * containing only declared fields, or { ok: false, reason, detail }.
 * reason is one of: unknown_tool, schema_invalid.
 */
export function validateToolArgs(tool, args) {
  if (typeof tool !== 'string' || !Object.hasOwn(SCHEMAS, tool)) {
    return { ok: false, reason: 'unknown_tool', detail: `unknown tool: ${String(tool)}` };
  }
  if (args === null || typeof args !== 'object' || Array.isArray(args)) {
    return { ok: false, reason: 'schema_invalid', detail: 'args must be a JSON object' };
  }
  const schema = SCHEMAS[tool];
  const normalized = {};
  for (const key of Object.keys(args)) {
    if (!Object.hasOwn(schema.fields, key)) {
      return { ok: false, reason: 'schema_invalid', detail: `unexpected field: ${key}` };
    }
  }
  for (const key of schema.required) {
    if (!Object.hasOwn(args, key)) {
      return { ok: false, reason: 'schema_invalid', detail: `missing required field: ${key}` };
    }
  }
  for (const [key, spec] of Object.entries(schema.fields)) {
    if (!Object.hasOwn(args, key)) continue;
    const value = args[key];
    if (spec.type === 'string') {
      if (typeof value !== 'string') {
        return { ok: false, reason: 'schema_invalid', detail: `${key} must be a string` };
      }
      if (value.length < (spec.minLength ?? 0) || value.length > spec.maxLength) {
        return { ok: false, reason: 'schema_invalid', detail: `${key} length out of range` };
      }
    } else if (spec.type === 'integer') {
      if (!Number.isInteger(value)) {
        return { ok: false, reason: 'schema_invalid', detail: `${key} must be an integer` };
      }
      if (value < spec.min || value > spec.max) {
        return { ok: false, reason: 'schema_invalid', detail: `${key} out of range` };
      }
    } else {
      throw new Error(`unsupported schema type: ${spec.type}`);
    }
    normalized[key] = value;
  }
  return { ok: true, args: normalized };
}
