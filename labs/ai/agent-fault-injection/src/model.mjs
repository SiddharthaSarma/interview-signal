// Scripted fake model. It never talks to an LLM or network; each step returns
// a synthetic proposal, or a function that may deliberately follow injected
// text from a tool result so the guardrails can be tested against it.
export class ScriptedModel {
  constructor(script = []) {
    if (!Array.isArray(script)) throw new TypeError('fake model script must be an array');
    this.script = script;
    this.step = 0;
  }

  get remaining() {
    return this.script.length - this.step;
  }

  next(context = {}) {
    if (this.step >= this.script.length) throw new Error('fake model script exhausted');
    const entry = this.script[this.step++];
    const proposal = typeof entry === 'function' ? entry(context) : structuredClone(entry);
    if (proposal === null || typeof proposal !== 'object' || Array.isArray(proposal)) {
      throw new Error('fake model step must return a proposal object');
    }
    return proposal;
  }
}
