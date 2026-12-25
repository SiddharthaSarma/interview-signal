#!/usr/bin/env node
// Deterministic walkthrough: run a synthetic plan, stream it to a client with one
// dropped connection, then show the commit-before-checkpoint crash and resume.
// All IDs, payments, tickets, timestamps, and effects are synthetic fixtures.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SimClock } from './src/clock.mjs';
import { EventStore } from './src/event-store.mjs';
import { DurableRunner, SimulatedCrash } from './src/durable-run.mjs';
import { FakeTool } from './src/fake-executor.mjs';
import { StreamClient } from './src/stream-client.mjs';
import { projectIntents } from './src/projection.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const { scenarios } = JSON.parse(readFileSync(join(here, 'fixtures', 'run-scenarios.json'), 'utf8'));
const plan = structuredClone(scenarios.refund_and_notify);

function newWorld() {
  const clock = new SimClock();
  const store = new EventStore({ clock: () => clock.now() });
  const tool = new FakeTool({ clock: () => clock.now() });
  const runner = new DurableRunner({ store, tool, clock: () => clock.now() });
  return { clock, store, tool, runner };
}

console.log('== Synthetic durable-streaming demo (no real payments, network, or model calls) ==');
const world = newWorld();
const run = world.runner.runToCompletion({ plan });
console.log(`run ${plan.run_id}: status=${run.status}, effects=${run.effectCount ?? world.tool.effectCount()}`);
console.log('event log:');
for (const event of world.store.all(plan.run_id)) {
  console.log(`  ${String(event.seq).padStart(2)} ${event.event_id} ${event.type}`);
}

const live = new StreamClient({ runId: plan.run_id, pageSize: 4 });
const events = world.store.all(plan.run_id);
const cut = events.find((e) => e.type === 'intent.sent');
for (const event of events) {
  if (event.seq <= cut.seq) live.applyEvent(event);
}
console.log(`\nclient disconnects at cursor ${live.cursor} (mid-run); trace has ${events.length} events`);
world.clock.advance(1000);
const frame = world.store.heartbeat(plan.run_id, world.clock.now());
console.log(`heartbeat last_seq=${frame.last_seq} -> client says '${live.heartbeat(frame, world.clock.now())}'`);
const replay = live.reconnect(world.store, { pageSize: 4 });
console.log(
  `reconnect: cursor ${replay.cursorAtStart} -> ${replay.cursorAfter}, pages=${replay.pages}, received=${replay.received}, duplicates=${live.duplicates}`,
);
console.log(
  `client: status=${live.status}, calls=${live.calls.size}, intents=${live.intents.size}, assembly_gaps=${live.assemblyGaps}, integrity_errors=${live.integrityErrors}`,
);
console.log(`effects in fake external world: ${world.tool.effectCount()}`);
console.log(`intents: ${[...projectIntents(world.store.all(plan.run_id)).values()].map((i) => `${i.call_id}=${i.status}`).join(', ')}`);

console.log('\n== Commit-before-checkpoint crash and resume ==');
const crashWorld = newWorld();
let crashed = false;
try {
  crashWorld.runner.runToCompletion({
    plan,
    hooks: {
      afterExternalCommit: ({ callId }) => {
        if (callId === 'call_refund_a' && !crashed) {
          crashed = true;
          throw new SimulatedCrash('after_external_commit_before_checkpoint');
        }
      },
    },
  });
} catch (err) {
  console.log(`process died: ${err.name} (${err.where})`);
}
console.log(
  `after crash: effects=${crashWorld.tool.effectCount()}, terminal=${crashWorld.store.isTerminal(plan.run_id)}, intent_a=${projectIntents(crashWorld.store.all(plan.run_id)).get('intent_run_refund_01_call_refund_a').status}`,
);
const streamOnly = new StreamClient({ runId: plan.run_id });
streamOnly.reconnect(crashWorld.store);
console.log(
  `client stream resume only: status=${streamOnly.status}, terminal=${streamOnly.terminal}, effects still=${crashWorld.tool.effectCount()} (no tool executed by client)`,
);
const resumed = crashWorld.runner.resume({ plan });
console.log(
  `durable run resume: status=${resumed.status}, effects=${crashWorld.tool.effectCount()}, attempts=${crashWorld.tool.attempts.map((a) => `${a.call_id}:${a.behavior}`).join(' ')}, reconcile_calls=${crashWorld.tool.reconcileCalls.length}`,
);
streamOnly.reconnect(crashWorld.store);
console.log(
  `client catches up: status=${streamOnly.status}, cursor=${streamOnly.cursor}, reconciled intent=${[...streamOnly.intents.values()].filter((i) => i.reconciled).map((i) => i.call_id).join(',')}`,
);
