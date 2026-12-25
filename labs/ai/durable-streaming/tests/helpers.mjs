import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SimClock } from '../src/clock.mjs';
import { EventStore } from '../src/event-store.mjs';
import { DurableRunner } from '../src/durable-run.mjs';
import { FakeTool } from '../src/fake-executor.mjs';
import { StreamClient } from '../src/stream-client.mjs';
import { projectIntents } from '../src/projection.mjs';

const FIXTURE_PATH = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'run-scenarios.json');

export function loadScenarioFile() {
  return JSON.parse(readFileSync(FIXTURE_PATH, 'utf8'));
}

export function clonePlan(name) {
  const scenario = loadScenarioFile().scenarios[name];
  if (!scenario) throw new Error(`unknown scenario: ${name}`);
  return structuredClone(scenario);
}

export function makeWorld({ toolOptions = {}, runnerOptions = {}, clientOptions = {} } = {}) {
  const clock = new SimClock();
  const store = new EventStore({ clock: () => clock.now() });
  const tool = new FakeTool({ clock: () => clock.now(), ...toolOptions });
  const runner = new DurableRunner({ store, tool, clock: () => clock.now(), ...runnerOptions });
  return { clock, store, tool, runner, clientOptions };
}

export function newClient(world, plan, options = {}) {
  return new StreamClient({ runId: plan.run_id, ...world.clientOptions, ...options });
}

/** Deliver persisted events in order, simulating a live stream (optionally only a prefix). */
export function deliverInOrder(client, store, { fromSeq = client.cursor + 1, untilSeq = store.lastSeq(client.runId) } = {}) {
  let delivered = 0;
  let seq = fromSeq;
  while (seq <= untilSeq) {
    const page = store.readRange(client.runId, seq, 3);
    if (page.events.length === 0) break;
    for (const event of page.events) {
      if (event.seq > untilSeq) break;
      client.applyEvent(event);
      delivered += 1;
    }
    seq = page.nextFromSeq;
  }
  return delivered;
}

export function typesOf(store, runId) {
  return store.all(runId).map((event) => event.type);
}

export function eventsOfType(store, runId, type) {
  return store.all(runId).filter((event) => event.type === type);
}

export function intentByCall(store, runId, callId) {
  for (const intent of projectIntents(store.all(runId)).values()) {
    if (intent.call_id === callId) return intent;
  }
  return null;
}

export function effectsForCall(store, runId, callId) {
  const intent = intentByCall(store, runId, callId);
  return intent?.status === 'COMPLETED' ? intent.receipt : null;
}
