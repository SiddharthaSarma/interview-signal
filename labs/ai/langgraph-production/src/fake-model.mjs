// Deterministic fake chat model adapter.
//
// ADAPTED, NOT A REAL PROVIDER SDK. It mirrors the parts of the pinned
// LangChain chat-model contract the example relies on:
//   - `bindTools(toolSpecs)` -> bound model that knows the allowed tools;
//   - `invoke(messages, {modelKey, signal, onToken})` -> assistant message with
//     `content`, `tool_calls` [{id, name, args}], and `structured`;
//   - `stream(messages, {modelKey, signal})` -> async iterable of token chunks
//     ({role:'assistant', content}); checks AbortSignal between chunks.
// In real LangChain/LangGraph: tool binding uses `bindTools`, structured output
// uses `withStructuredOutput`/tool binding (provider dependent), and token
// streaming is delivered through `.stream()`/callbacks so `streamMode:'messages'`
// sees chunks. Here `invoke` takes an `onToken` callback and the node bridges it
// to the adapter's `messages` stream. Provider differences (fragmented JSON
// tool args, strict schemas, cancellation) are documented in
// fixtures/provider-differences.json; this adapter normalizes tool arguments to
// an object so the graph logic is deterministic.
import { ModelCancelledError, ModelScriptError } from './errors.mjs';

export class FakeChatModel {
  constructor({ scripts }) {
    if (!scripts || typeof scripts !== 'object') throw new Error('FakeChatModel requires scripts');
    this.scripts = scripts;
    this.calls = [];
  }

  /** Like LangChain's bindTools: returns a model bound to the given tool specs. */
  bindTools(toolSpecs) {
    return new BoundFakeChatModel(this, toolSpecs.map((tool) => tool.name));
  }
}

class BoundFakeChatModel {
  constructor(model, boundToolNames) {
    this.model = model;
    this.boundToolNames = [...boundToolNames];
  }

  _resolve(modelKey) {
    const script = this.model.scripts[modelKey];
    if (!script) throw new ModelScriptError('E_MODEL_SCRIPT', `no fake-model script for "${modelKey}"`);
    return script;
  }

  _turnFor(script, messages, modelKey) {
    const turns = script.turns ?? [];
    if (turns.length === 0) throw new ModelScriptError('E_MODEL_SCRIPT', `script "${modelKey}" has no turns`);
    const assistantTurns = messages.filter((message) => message.role === 'assistant').length;
    if (assistantTurns >= turns.length) {
      throw new ModelScriptError('E_MODEL_TURN', `script "${modelKey}" has ${turns.length} turn(s); model was invoked for turn ${assistantTurns + 1}`);
    }
    return turns[assistantTurns];
  }

  /**
   * Mirror an invoke on a bound chat model. Scripted `tokens` are emitted through
   * `onToken` (with an AbortSignal check between tokens), then the assistant
   * message (tool_calls and/or structured output) is returned.
   */
  async invoke(messages, options = {}) {
    const { modelKey, signal = null, onToken = null } = options;
    const script = this._resolve(modelKey);
    const turn = this._turnFor(script, messages, modelKey);
    const tokens = turn.tokens ?? [];
    for (const token of tokens) {
      if (signal?.aborted) throw new ModelCancelledError('model generation aborted before token');
      if (onToken) onToken(token);
      // Yield a microtask so a caller/test can abort between tokens, and so
      // streaming events are interleaved with node execution asynchronously.
      await Promise.resolve();
    }
    if (signal?.aborted) throw new ModelCancelledError('model generation aborted after token stream');
    const toolCalls = (turn.toolCalls ?? []).map((call) => ({
      id: call.id ?? null,
      name: call.name,
      args: call.args === undefined ? {} : call.args
    }));
    const message = {
      role: 'assistant',
      content: tokens.join(''),
      tool_calls: toolCalls,
      structured: turn.structured ?? null
    };
    this.model.calls.push({
      modelKey,
      boundTools: [...this.boundToolNames],
      toolCalls: toolCalls.map((call) => ({ id: call.id, name: call.name, args: call.args })),
      structured: message.structured
    });
    return message;
  }

  /** Mirror a streaming chat-model call: yields token chunks and honors AbortSignal. */
  async *stream(messages, options = {}) {
    const { modelKey, signal = null } = options;
    const script = this._resolve(modelKey);
    const turn = this._turnFor(script, messages, modelKey);
    const tokens = turn.tokens ?? [];
    for (const token of tokens) {
      if (signal?.aborted) throw new ModelCancelledError('model stream aborted before token');
      yield { role: 'assistant', content: token };
      await Promise.resolve();
    }
  }
}
