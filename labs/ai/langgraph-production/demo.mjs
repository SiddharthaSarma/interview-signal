// Deterministic AP-20 demo. Run from the repository root:
//   node labs/ai/langgraph-production/demo.mjs
//
// Runs the ADAPTED in-memory LangGraph-compatible runtime + fake model (the
// pinned real packages are NOT installed in this repo). Deterministic IDs and
// counts; no wall-clock timings are printed.
import { MemorySaver, Command } from './src/langgraph-adapter.mjs';
import { SimulatedCrashError } from './src/errors.mjs';
import { buildRefundGraph, loadLangGraphFixtures, requestInput, threadConfig } from './src/refund-graph.mjs';
import { PINNED_PACKAGES, SNAPSHOT_DATE } from './src/pinned-versions.mjs';

class CrashOnceSaver extends MemorySaver {
  constructor(nodeName) {
    super();
    this.crashNode = nodeName;
    this.crashed = false;
  }
  async put(config, checkpoint, metadata = {}, newVersions = {}) {
    if (!this.crashed && metadata?.node === this.crashNode) {
      this.crashed = true;
      throw new SimulatedCrashError(`checkpoint_after_${this.crashNode}`);
    }
    return super.put(config, checkpoint, metadata, newVersions);
  }
}

async function collect(stream) {
  const events = [];
  const iterator = stream[Symbol.asyncIterator]();
  while (true) {
    const { value, done } = await iterator.next();
    if (done) return { events, result: value };
    events.push(value);
  }
}

const fixtures = loadLangGraphFixtures();
const req = (id) => fixtures.requests.find((item) => item.id === id);
const lines = [];
lines.push('LangGraph production example — deterministic demo (SIMULATED / ADAPTED runtime, no network or real provider)');
lines.push(`snapshot=${SNAPSHOT_DATE} target pins: ${Object.entries(PINNED_PACKAGES).map(([name, info]) => `${name}@${info.version}`).join(', ')}`);
lines.push('');

// 1. Auto-approved small refund: fine-grained stream vs durable run events.
{
  const app = buildRefundGraph({ orders: fixtures.orders, modelScripts: fixtures.modelScripts });
  const request = req('req-1001');
  const { events, result } = await collect(
    app.graph.stream(requestInput(request), {
      ...threadConfig(request.threadId),
      streamMode: ['updates', 'custom', 'messages', 'checkpoints']
    })
  );
  const modeCounts = {};
  for (const [mode] of events) modeCounts[mode] = (modeCounts[mode] ?? 0) + 1;
  const durableTypes = app.eventLog.typesFor(result.runId);
  lines.push('[1] auto-approved small refund (req-1001, order ord_1001, $25.00 <= $50.00 limit)');
  lines.push(`  result: status=${result.status} final_state=${result.state.status} refund=${result.state.refund.refundId}/${result.state.refund.amountCents}c response="${result.state.response}"`);
  lines.push(`  stream: updates=${modeCounts.updates} custom=${modeCounts.custom} messages=${modeCounts.messages} checkpoints=${modeCounts.checkpoints} (ephemeral; not in durable log)`);
  lines.push(`  durable events: count=${durableTypes.length} unique=${[...new Set(durableTypes)].sort().join(',')}`);
  lines.push(`  ledger evidence: ${app.ledger.evidence.map((entry) => entry.type).join(' -> ')}; provider dispatches=${app.provider.dispatches}`);
}

// 2. High-value refund: interrupt, approval required, resume, duplicate no-op.
{
  const app = buildRefundGraph({ orders: fixtures.orders, modelScripts: fixtures.modelScripts });
  const request = req('req-1002');
  const started = await app.graph.invoke(requestInput(request), threadConfig(request.threadId));
  lines.push('');
  lines.push('[2] high-value refund requiring human approval (req-1002, order ord_1002, $180.00 > $50.00 limit)');
  lines.push(`  before approval: status=${started.status} interrupt=${started.interrupt.node} amount=${started.interrupt.value.amountCents}c triggers=${started.interrupt.value.approvalTriggers.join(',')}; dispatches=${app.provider.dispatches} ledger=${app.ledger.evidence.length}`);
  const resumed = await app.graph.invoke(new Command({ resume: fixtures.approvals.approve_1002 }), threadConfig(request.threadId));
  lines.push(`  after approve: status=${resumed.status} final_state=${resumed.state.status} refund=${resumed.state.refund.refundId} dispatches=${app.provider.dispatches} ledger=${app.ledger.evidence.map((entry) => entry.type).join(' -> ')}`);
  const duplicate = await app.graph.invoke(null, threadConfig(request.threadId));
  lines.push(`  duplicate resume: status=${duplicate.status} duplicate=${duplicate.duplicateResume === true} dispatches=${app.provider.dispatches}`);
}

// 3. Crash after side effect committed but before checkpoint; resume replays idempotently.
{
  const saver = new CrashOnceSaver('execute_refund');
  const app = buildRefundGraph({ orders: fixtures.orders, modelScripts: fixtures.modelScripts, checkpointer: saver });
  const request = req('req-1001');
  let crashCode = 'none';
  try {
    await app.graph.invoke(requestInput(request), threadConfig(request.threadId));
  } catch (error) {
    crashCode = error instanceof SimulatedCrashError ? error.point : error.code ?? error.name;
  }
  const snapshot = await app.graph.getState(threadConfig(request.threadId));
  const beforeResume = { dispatches: app.provider.dispatches, ledger: app.ledger.evidence.map((entry) => entry.type).join(' -> ') };
  const resumed = await app.graph.resume(request.threadId);
  lines.push('');
  lines.push('[3] simulated crash AFTER refund commit, BEFORE checkpoint (execute_refund)');
  lines.push(`  crash=${crashCode} next=${snapshot.next.join(',')} state.refund=${snapshot.values.refund ?? 'undefined'}; before_resume dispatches=${beforeResume.dispatches} ledger=${beforeResume.ledger}`);
  lines.push(`  resume: status=${resumed.status} final_state=${resumed.state.status} refund=${resumed.state.refund.refundId} execute_audit=${resumed.state.audit.filter((entry) => entry.node === 'execute_refund').map((entry) => entry.event).join(',')}; dispatches=${app.provider.dispatches} ledger=${app.ledger.evidence.map((entry) => entry.type).join(' -> ')}`);
}

// 4. Crash after provider commit before ledger commit (unknown outcome): reconcile by key.
{
  const app = buildRefundGraph({ orders: fixtures.orders, modelScripts: fixtures.modelScripts });
  const request = req('req-1001');
  app.ledger.crashAt = { point: 'after_provider_commit' };
  let crashCode = 'none';
  try {
    await app.graph.invoke(requestInput(request), threadConfig(request.threadId));
  } catch (error) {
    crashCode = error instanceof SimulatedCrashError ? error.point : error.code ?? error.name;
  }
  const beforeResume = { dispatches: app.provider.dispatches, ledger: app.ledger.evidence.map((entry) => entry.type).join(' -> ') };
  const resumed = await app.graph.resume(request.threadId);
  lines.push('');
  lines.push('[4] simulated crash AFTER provider commit, BEFORE ledger commit record (unknown outcome)');
  lines.push(`  crash=${crashCode}; after_crash dispatches=${beforeResume.dispatches} ledger=${beforeResume.ledger}`);
  lines.push(`  resume: status=${resumed.status} final_state=${resumed.state.status} refund=${resumed.state.refund.refundId} execute_audit=${resumed.state.audit.filter((entry) => entry.node === 'execute_refund').map((entry) => entry.event).join(',')}; dispatches=${app.provider.dispatches} provider_lookups=${app.provider.lookups}`);
  lines.push(`  ledger: ${app.ledger.evidence.map((entry) => entry.type).join(' -> ')}`);
}

// 5. Crash after intent before dispatch: resume dispatches once.
{
  const app = buildRefundGraph({ orders: fixtures.orders, modelScripts: fixtures.modelScripts });
  const request = req('req-1001');
  app.ledger.crashAt = { point: 'after_intent' };
  try {
    await app.graph.invoke(requestInput(request), threadConfig(request.threadId));
  } catch {
    // expected
  }
  const beforeResume = { dispatches: app.provider.dispatches, intents: app.ledger.intents.size, refunds: app.ledger.refunds.size };
  const resumed = await app.graph.resume(request.threadId);
  lines.push('');
  lines.push('[5] simulated crash AFTER write-ahead intent, BEFORE provider dispatch');
  lines.push(`  after_crash dispatches=${beforeResume.dispatches} intents=${beforeResume.intents} refunds=${beforeResume.refunds}`);
  lines.push(`  resume: status=${resumed.status} refund=${resumed.state.refund.refundId}; dispatches=${app.provider.dispatches} ledger=${app.ledger.evidence.map((entry) => entry.type).join(' -> ')}`);
}

// 6. Model-independent policy: ineligible order, model confidence 0.99 cannot authorize.
{
  const app = buildRefundGraph({ orders: fixtures.orders, modelScripts: fixtures.modelScripts });
  const request = req('req-1004');
  const result = await app.graph.invoke(requestInput(request), threadConfig(request.threadId));
  lines.push('');
  lines.push('[6] model says approve with confidence 0.99 on a shipped (ineligible) order');
  lines.push(`  result: status=${result.status} final_state=${result.state.status} policy=${result.state.decision.outcome} reasons=${result.state.decision.reasons.join(',')} refund=${result.state.refund ?? 'none'} dispatches=${app.provider.dispatches}`);
}

lines.push('');
lines.push(`provider differences matrix: ${fixtures.providerDifferences.providers.map((provider) => provider.id).join(', ')} (sources accessed ${fixtures.providerDifferences.snapshotDate}; see fixtures/provider-differences.json)`);
console.log(lines.join('\n'));
