// DO NOT USE — deliberately broken stream client used only by tests/broken.test.mjs.
// It demonstrates the failures a naive UI/consumer exhibits:
//   - no event_id/seq dedupe: a duplicate start creates a second tool card and a
//     duplicate delta appends the same fragment again
//   - cursor is "last seq arrived", so out-of-order events move it backwards
//   - no terminal immutability: events after the terminal mutate rendered state
//   - no fragment buffering: the first fragment is exposed as if it were complete args
//   - heartbeats are ignored, so a missed-event gap is never detected
export class NaiveStreamClient {
  constructor(runId) {
    this.runId = runId;
    this.cursor = 0;
    this.status = 'idle';
    this.terminal = false;
    this.terminalEffects = [];
    this.calls = [];
    this.intents = [];
    this.results = [];
  }

  applyEvent(event) {
    if (event.run_id !== this.runId) throw new Error('wrong run');
    this.cursor = event.seq; // BUG: last arrived, not last contiguous applied
    const data = event.data ?? {};
    switch (event.type) {
      case 'run.started':
        this.status = 'running';
        break;
      case 'tool_call.start':
        // BUG: no dedupe by event_id; replay/duplicate start adds another card.
        this.calls.push({
          call_id: data.call_id,
          tool: data.tool,
          argsPreview: '',
          args: null,
          status: 'streaming',
        });
        break;
      case 'tool_call.args_delta': {
        // BUG: uses the last matching card and exposes the first fragment as args.
        const call = [...this.calls].reverse().find((c) => c.call_id === data.call_id);
        if (call) {
          call.argsPreview += data.fragment;
          call.args = { partial_preview: call.argsPreview };
          if (data.final) call.status = 'streaming';
        }
        break;
      }
      case 'tool_call.assembled': {
        const call = [...this.calls].reverse().find((c) => c.call_id === data.call_id);
        if (call) {
          call.args = data.args;
          call.status = 'assembled';
        }
        break;
      }
      case 'intent.persisted':
        // BUG: duplicate persisted events add duplicate intents.
        this.intents.push({ intent_id: data.intent_id, call_id: data.call_id, status: 'PENDING' });
        break;
      case 'intent.sent':
        this._mutateIntent(data.intent_id, 'SENT');
        break;
      case 'intent.completed': {
        this._mutateIntent(data.intent_id, 'COMPLETED');
        this.results.push(data.receipt);
        break;
      }
      case 'run.completed':
      case 'run.failed':
      case 'run.cancelled':
        // BUG: no immutability guard; later events mutate state after this.
        this.terminal = true;
        this.status = event.type === 'run.completed' ? 'completed' : event.type === 'run.failed' ? 'failed' : 'cancelled';
        this.terminalEffects = [...(data.effects_committed ?? [])];
        break;
      default:
        break;
    }
  }

  _mutateIntent(intentId, status) {
    const intent = this.intents.find((i) => i.intent_id === intentId);
    if (intent) intent.status = status;
  }

  // BUG: heartbeats are ignored; a gap between cursor and last_seq is not detected.
  heartbeat() {
    return 'ignored';
  }

  snapshot() {
    return {
      cursor: this.cursor,
      status: this.status,
      terminal: this.terminal,
      terminal_effects: this.terminalEffects,
      calls: this.calls.map((c) => ({ call_id: c.call_id, args: c.args, status: c.status })),
      intents: this.intents.map((i) => ({ ...i })),
      results: [...this.results],
    };
  }
}
