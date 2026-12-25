import { createHash } from 'node:crypto';

// Deterministic canonical JSON: object keys sorted, arrays order-preserving.
// Used for args_hash so the same normalized intent always hashes to the same value.
export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`;
}

export function sha256Hex(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

export function argsHash(args) {
  return `sha256:${sha256Hex(canonicalJson(args))}`;
}
