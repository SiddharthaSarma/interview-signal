// Opaque IDs are scoped: event_id is unique within a run; intent/key/step IDs are
// deterministic here so synthetic fixtures can address them. Production IDs must be
// collision-resistant and allocated server-side (not derived from user input).
export function stepIdFor(runId, index) {
  return `step_${runId}_${String(index).padStart(2, '0')}`;
}

export function eventIdFor(runId, seq) {
  return `evt_${runId}_${String(seq).padStart(6, '0')}`;
}

export function intentIdFor(runId, callId) {
  return `intent_${runId}_${callId}`;
}

export function idempotencyKeyFor(runId, callId) {
  return `idem_${runId}_${callId}`;
}
