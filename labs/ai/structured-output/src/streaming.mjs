// Streaming semantics for the structured-output toy.
//
// A token prefix is not a valid object. Events:
//   delta          provisional bytes appended to the accumulated output
//   field_complete optional *hint* that a top-level field looks syntactically
//                  complete; still provisional and NOT schema/semantic-validated
//   terminal       status: completed | length | incomplete | error | cancelled
// Only a terminal `completed` event may be marked final. The decoder never
// executes side effects; the caller must validate the terminal text and commit
// an idempotent action separately (see repair.mjs).
//
// field_complete detection is a deliberately tiny scanner for the canonical
// compact JSON this lab emits. It is not a general incremental JSON parser.
// Numbers/booleans are treated as complete only at a delimiter boundary (',' or
// '}'), because a number prefix like "1" can extend to "12"; strings complete at
// their closing quote. Containers complete at their balanced close.

const DELIMITERS = new Set([',', '}']);

function skipString(text, start) {
  // text[start] === '"'; returns index after closing quote or null if unclosed.
  let i = start + 1;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '\\') {
      i += 2;
      continue;
    }
    if (ch === '"') return i + 1;
    i++;
  }
  return null;
}

function skipBalanced(text, start) {
  // text[start] is '{' or '['; returns index after matching close or null.
  const stack = [];
  let i = start;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '"') {
      const end = skipString(text, i);
      if (end === null) return null;
      i = end;
      continue;
    }
    if (ch === '{' || ch === '[') stack.push(ch === '{' ? '}' : ']');
    else if (ch === '}' || ch === ']') {
      if (stack.length === 0 || stack[stack.length - 1] !== ch) return null;
      stack.pop();
      if (stack.length === 0) return i + 1;
    }
    i++;
  }
  return null;
}

function skipPrimitive(text, start) {
  // Scan a number/boolean/null literal; returns index of first delimiter or
  // text.length. The value is only syntactically complete if a delimiter
  // follows (or the schema guarantees the literal cannot extend; this toy
  // conservatively waits for a delimiter).
  let i = start;
  while (i < text.length && !DELIMITERS.has(text[i])) i++;
  return i;
}

/**
 * Return the top-level object properties whose value is syntactically complete
 * at the current accumulated output boundary. Works only for top-level objects
 * emitted in schema property order; returns [] for non-object schemas.
 */
export function completedTopLevelFields(text, schema) {
  if (!schema || schema.type !== 'object' || !text.startsWith('{')) return [];
  const completed = [];
  let i = 1;
  if (i >= text.length) return [];
  if (text[i] === '}') {
    // Only valid if the object has no required properties; whole object closed.
    return [];
  }
  while (i < text.length) {
    if (text[i] !== '"') break;
    const keyEnd = skipString(text, i);
    if (keyEnd === null) break;
    const key = JSON.parse(text.slice(i, keyEnd));
    i = keyEnd;
    if (text[i] !== ':') break;
    i++;
    if (i >= text.length) break;
    let valueEnd;
    let complete = false;
    if (text[i] === '"') {
      valueEnd = skipString(text, i);
      if (valueEnd === null) break;
      complete = true;
    } else if (text[i] === '{' || text[i] === '[') {
      valueEnd = skipBalanced(text, i);
      if (valueEnd === null) break;
      complete = true;
    } else {
      valueEnd = skipPrimitive(text, i);
      // Complete only if a delimiter follows; at end-of-input a number could
      // still grow on the next token, so it is not considered complete yet.
      complete = valueEnd < text.length && DELIMITERS.has(text[valueEnd]);
    }
    if (complete) completed.push(key);
    i = valueEnd;
    if (i >= text.length) break;
    if (text[i] === ',') {
      i++;
      if (i >= text.length) break;
      continue;
    }
    if (text[i] === '}') {
      // Object closed; nothing more can be completed at this boundary.
      break;
    }
    // Value is complete (e.g. a closed string) but its delimiter token has not
    // arrived yet; stop scanning and wait for the next boundary.
    break;
  }
  return completed;
}
