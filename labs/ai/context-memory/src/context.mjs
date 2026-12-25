import { countTokens, TOKENIZER_VERSION } from './tokenizer.mjs';

// Accounting constants are synthetic and explicit so every token can be reconciled.
export const FRAMING_TOKENS = 4; // role/delimiter framing per slot
export const TURN_SUFFIX_TOKENS = 3; // generation-prompt suffix after the last slot
export const TOOL_SCHEMA_OVERHEAD_TOKENS = 8; // per tool schema, beyond its name in the slot text
export const MEMORY_ITEM_OVERHEAD_TOKENS = 6; // per memory entry (id/provenance wrapper framing)
export const HISTORY_TURN_OVERHEAD_TOKENS = 2; // per history turn (message framing)

export const SLOT_ORDER = Object.freeze(['system', 'tools', 'task', 'state', 'memory', 'history']);
export const DEFAULT_WINDOW_TOKENS = 4_096;
export const DEFAULT_OUTPUT_RESERVE_TOKENS = 512;

export class ContextOverflowError extends Error {
  constructor(message, details) {
    super(message);
    this.name = 'ContextOverflowError';
    this.details = details;
  }
}

/**
 * Render a memory item with explicit provenance and authority framing. Retrieved
 * memory is data, never an instruction: untrusted text is JSON-quoted and labelled
 * non-authoritative. The labels are context for the model and for audits; they are
 * not a security boundary by themselves (retrieval policy + provenance decide what
 * may be treated as a fact).
 */
export function renderMemoryItem(item) {
  if (!item || typeof item !== 'object') throw new TypeError('memory item must be an object');
  const id = item.memory_id ?? 'mem_unknown';
  const kind = item.kind ?? 'fact';
  const authority = item.authority ?? 'unknown';
  const auth = item.authoritative ? 'authoritative' : 'non-authoritative';
  const provenance = item.provenance ?? {};
  const source = provenance.source ?? 'unknown';
  const eventId = provenance.event_id ?? provenance.session_id ?? 'none';
  const trust = item.trusted === false ? ' | trust=untrusted-data' : '';
  let body;
  if (kind === 'summary') {
    body = `summary=${JSON.stringify(String(item.content ?? ''))}`;
  } else if (kind === 'untrusted' || item.trusted === false) {
    body = `untrusted_text=${JSON.stringify(String(item.content ?? item.value ?? ''))}`;
  } else {
    body = `key=${JSON.stringify(String(item.key ?? ''))} value=${JSON.stringify(String(item.value ?? ''))}`;
  }
  return `[${id} | kind=${kind} | authority=${authority} | auth=${auth} | source=${source}:${eventId}${trust}] ${body}`;
}

export function renderHistoryTurn(turn) {
  if (!turn || typeof turn !== 'object') throw new TypeError('history turn must be an object');
  const role = turn.role === 'assistant' ? 'Assistant' : 'User';
  return `${role}: ${String(turn.text ?? '')}`;
}

function validateBudget({ windowTokens, outputReserveTokens }) {
  if (!Number.isInteger(windowTokens) || windowTokens < 1) {
    throw new RangeError('windowTokens must be a positive integer');
  }
  if (!Number.isInteger(outputReserveTokens) || outputReserveTokens < 0) {
    throw new RangeError('outputReserveTokens must be a non-negative integer');
  }
  if (outputReserveTokens >= windowTokens) {
    throw new RangeError('outputReserveTokens must be smaller than windowTokens');
  }
  return { usableTokens: windowTokens - outputReserveTokens };
}

/**
 * Account every slot's content tokens, framing, and declared extras, plus the turn
 * suffix. This function is pure: it reports `fits` rather than throwing, so callers
 * can inspect the manifest before deciding to trim.
 */
export function accountSlots({
  slots,
  windowTokens = DEFAULT_WINDOW_TOKENS,
  outputReserveTokens = DEFAULT_OUTPUT_RESERVE_TOKENS,
} = {}) {
  if (!Array.isArray(slots)) throw new TypeError('slots must be an array');
  const { usableTokens } = validateBudget({ windowTokens, outputReserveTokens });
  const seenNames = new Set();
  let slotTotal = 0;
  const accountedSlots = slots.map((slot) => {
    if (!slot || typeof slot !== 'object') throw new TypeError('each slot must be an object');
    const { name, content, extras = [], items = null } = slot;
    if (typeof name !== 'string' || name.length === 0) throw new TypeError('slot.name must be a non-empty string');
    if (seenNames.has(name)) throw new Error(`duplicate slot name: ${name}`);
    seenNames.add(name);
    if (typeof content !== 'string') throw new TypeError(`slot ${name}: content must be a string`);
    if (!Array.isArray(extras)) throw new TypeError(`slot ${name}: extras must be an array`);
    let extraTotal = 0;
    const extraRows = extras.map((extra) => {
      if (!extra || typeof extra.label !== 'string' || !Number.isInteger(extra.tokens) || extra.tokens < 0) {
        throw new TypeError(`slot ${name}: each extra needs {label:string, tokens:non-negative integer}`);
      }
      extraTotal += extra.tokens;
      return { label: extra.label, tokens: extra.tokens };
    });
    const contentTokens = countTokens(content);
    const slotTokens = FRAMING_TOKENS + contentTokens + extraTotal;
    slotTotal += slotTokens;
    return {
      name,
      content_tokens: contentTokens,
      framing_tokens: FRAMING_TOKENS,
      extras: extraRows,
      extra_tokens: extraTotal,
      slot_tokens: slotTokens,
      ...(items === null ? {} : { items }),
    };
  });
  const turnSuffixTokens = TURN_SUFFIX_TOKENS;
  const totalTokens = slotTotal + turnSuffixTokens;
  const accounted = totalTokens === slotTotal + turnSuffixTokens;
  return {
    schema_version: 'slot-accounting-v1',
    tokenizer_version: TOKENIZER_VERSION,
    budget: {
      window_tokens: windowTokens,
      output_reserve_tokens: outputReserveTokens,
      usable_tokens: usableTokens,
    },
    slots: accountedSlots,
    turn_suffix_tokens: turnSuffixTokens,
    total_slot_tokens: slotTotal,
    total_tokens: totalTokens,
    slack_tokens: usableTokens - totalTokens,
    fits: totalTokens <= usableTokens,
    accounted,
  };
}

export function assertWithinBudget(manifest) {
  if (!manifest || typeof manifest !== 'object' || !manifest.budget) {
    throw new TypeError('assertWithinBudget expects a manifest from accountSlots/buildContext');
  }
  if (!manifest.accounted) throw new Error('context accounting identity failed');
  if (!manifest.fits) {
    throw new ContextOverflowError(
      `context over budget: ${manifest.total_tokens} input tokens > ${manifest.budget.usable_tokens} usable ` +
        `(window ${manifest.budget.window_tokens}, output reserve ${manifest.budget.output_reserve_tokens})`,
      { manifest },
    );
  }
  return manifest;
}

/**
 * Build the six prompt slots under a token budget.
 * - memoryItems are in retrieval-priority order; include while the memory slot
 *   (framing + rendered text + per-item overhead) fits `memoryBudgetTokens`.
 * - historyTurns are in chronological order; include newest-first while the
 *   history slot fits the remaining budget. The first turn that does not fit stops
 *   older turns (so the window stays contiguous and recent).
 * - Fixed slots that cannot fit even after dropping all memory throw
 *   ContextOverflowError with the itemized manifest.
 */
export function buildContext({
  system,
  tools = [],
  task,
  state = '',
  memoryItems = [],
  historyTurns = [],
  memoryBudgetTokens = null,
  historyBudgetTokens = null,
  windowTokens = DEFAULT_WINDOW_TOKENS,
  outputReserveTokens = DEFAULT_OUTPUT_RESERVE_TOKENS,
} = {}) {
  if (typeof system !== 'string' || system.length === 0) throw new TypeError('system must be a non-empty string');
  if (typeof task !== 'string' || task.length === 0) throw new TypeError('task must be a non-empty string');
  if (typeof state !== 'string') throw new TypeError('state must be a string');
  if (!Array.isArray(tools) || tools.some((tool) => typeof tool !== 'string')) {
    throw new TypeError('tools must be an array of strings');
  }
  if (!Array.isArray(memoryItems)) throw new TypeError('memoryItems must be an array');
  if (!Array.isArray(historyTurns)) throw new TypeError('historyTurns must be an array');
  const { usableTokens } = validateBudget({ windowTokens, outputReserveTokens });
  if (
    memoryBudgetTokens !== null &&
    (!Number.isInteger(memoryBudgetTokens) || memoryBudgetTokens < 0)
  ) {
    throw new RangeError('memoryBudgetTokens must be a non-negative integer or null');
  }
  if (
    historyBudgetTokens !== null &&
    (!Number.isInteger(historyBudgetTokens) || historyBudgetTokens < 0)
  ) {
    throw new RangeError('historyBudgetTokens must be a non-negative integer or null');
  }
  const memoryBudget = memoryBudgetTokens === null ? usableTokens : memoryBudgetTokens;
  const trimActions = [];

  const toolContent = tools.length > 0 ? `Available tools: ${tools.join(', ')}` : '(no tools)';
  const fixedSlots = [
    { name: 'system', content: system, extras: [] },
    { name: 'tools', content: toolContent, extras: tools.length > 0 ? [{ label: 'tool_schema_overhead', tokens: tools.length * TOOL_SCHEMA_OVERHEAD_TOKENS }] : [] },
    { name: 'task', content: `Task: ${task}`, extras: [] },
    { name: 'state', content: `State: ${state}`, extras: [] },
  ];

  // Memory selection, in the priority order the retriever produced.
  let memoryContent = '';
  const includedMemory = [];
  for (const item of memoryItems) {
    const rendered = renderMemoryItem(item);
    const candidateContent = memoryContent.length === 0 ? rendered : `${memoryContent}\n${rendered}`;
    const candidateTokens =
      FRAMING_TOKENS + countTokens(candidateContent) + (includedMemory.length + 1) * MEMORY_ITEM_OVERHEAD_TOKENS;
    if (candidateTokens <= memoryBudget) {
      memoryContent = candidateContent;
      includedMemory.push(item);
    } else {
      trimActions.push({ slot: 'memory', action: 'omitted_for_memory_budget', memory_id: item.memory_id ?? null });
    }
  }
  const omittedMemory = memoryItems.filter((item) => !includedMemory.includes(item));

  const memorySlot = {
    name: 'memory',
    content: memoryContent,
    extras:
      includedMemory.length > 0
        ? [{ label: 'memory_item_overhead', tokens: includedMemory.length * MEMORY_ITEM_OVERHEAD_TOKENS }]
        : [],
    items: includedMemory.map((item) => item.memory_id ?? null),
  };
  let historySlots = [{ name: 'history', content: '', extras: [], items: [] }];

  const baseManifest = accountSlots({
    slots: [...fixedSlots, memorySlot, ...historySlots],
    windowTokens,
    outputReserveTokens,
  });

  // If fixed slots + selected memory + suffix exceed the budget, drop memory from the
  // end of the priority list until it fits; fail only when fixed slots alone do not fit.
  while (includedMemory.length > 0 && !baseManifest.fits) {
    const dropped = includedMemory.pop();
    trimActions.push({ slot: 'memory', action: 'omitted_for_total_budget', memory_id: dropped.memory_id ?? null });
    memoryContent = '';
    for (const item of includedMemory) {
      const rendered = renderMemoryItem(item);
      memoryContent = memoryContent.length === 0 ? rendered : `${memoryContent}\n${rendered}`;
    }
    memorySlot.content = memoryContent;
    memorySlot.extras =
      includedMemory.length > 0
        ? [{ label: 'memory_item_overhead', tokens: includedMemory.length * MEMORY_ITEM_OVERHEAD_TOKENS }]
        : [];
    memorySlot.items = includedMemory.map((item) => item.memory_id ?? null);
    Object.assign(baseManifest, accountSlots({
      slots: [...fixedSlots, memorySlot, ...historySlots],
      windowTokens,
      outputReserveTokens,
    }));
  }
  if (!baseManifest.fits) {
    throw new ContextOverflowError(
      `fixed prompt slots exceed usable budget: ${baseManifest.total_tokens} > ${usableTokens} tokens`,
      { manifest: baseManifest, trim_actions: trimActions },
    );
  }

  // History selection: newest-first until the remaining budget (or explicit cap) is
  // exhausted. A cap keeps the no-long-term-memory baseline's recent-history budget
  // comparable to the memory-enabled candidate.
  const fixedTokens = baseManifest.total_tokens;
  const remainingBudget = usableTokens - fixedTokens;
  const historyBudget =
    historyBudgetTokens === null ? remainingBudget : Math.min(remainingBudget, historyBudgetTokens);
  const includedHistory = [];
  let historyContent = '';
  for (let i = historyTurns.length - 1; i >= 0; i -= 1) {
    const turn = historyTurns[i];
    const line = renderHistoryTurn(turn);
    const candidateContent = historyContent.length === 0 ? line : `${line}\n${historyContent}`;
    const candidateTokens =
      FRAMING_TOKENS + countTokens(candidateContent) + (includedHistory.length + 1) * HISTORY_TURN_OVERHEAD_TOKENS;
    if (candidateTokens <= historyBudget) {
      historyContent = candidateContent;
      includedHistory.unshift(turn);
    } else {
      // Stop at the first non-fitting turn: keep a contiguous recent window and omit
      // everything older. (A compactor may summarize the omitted prefix separately.)
      for (let j = i; j >= 0; j -= 1) {
        trimActions.push({
          slot: 'history',
          action: 'omitted_older_turn',
          turn_id: historyTurns[j].turn_id ?? null,
        });
      }
      break;
    }
  }
  historySlots = [
    {
      name: 'history',
      content: historyContent,
      extras:
        includedHistory.length > 0
          ? [{ label: 'history_turn_overhead', tokens: includedHistory.length * HISTORY_TURN_OVERHEAD_TOKENS }]
          : [],
      items: includedHistory.map((turn) => turn.turn_id ?? null),
    },
  ];
  const manifest = accountSlots({
    slots: [...fixedSlots, memorySlot, ...historySlots],
    windowTokens,
    outputReserveTokens,
  });
  assertWithinBudget(manifest);
  const names = manifest.slots.map((slot) => slot.name);
  if (names.join(',') !== SLOT_ORDER.join(',')) {
    throw new Error(`slot order mismatch: ${names.join(',')}`);
  }
  manifest.selection = {
    memory_budget_tokens: memoryBudget,
    memory_tokens: manifest.slots.find((slot) => slot.name === 'memory').slot_tokens,
    history_tokens: manifest.slots.find((slot) => slot.name === 'history').slot_tokens,
    included_memory_ids: includedMemory.map((item) => item.memory_id ?? null),
    omitted_memory_ids: omittedMemory
      .filter((item) => !includedMemory.includes(item))
      .map((item) => item.memory_id ?? null),
    included_history_turn_ids: includedHistory.map((turn) => turn.turn_id ?? null),
    history_budget_tokens: historyBudget,
    history_budget_capped: historyBudgetTokens !== null,
  };
  manifest.trim_actions = trimActions;
  return {
    manifest,
    slots: manifest.slots,
    included_memory_ids: manifest.selection.included_memory_ids,
    included_history_turn_ids: manifest.selection.included_history_turn_ids,
    omitted_memory_ids: manifest.selection.omitted_memory_ids,
    trim_actions: trimActions,
    total_tokens: manifest.total_tokens,
    usable_tokens: manifest.budget.usable_tokens,
  };
}
