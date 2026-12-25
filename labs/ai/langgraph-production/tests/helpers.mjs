import { buildRefundGraph, loadLangGraphFixtures, requestInput, threadConfig } from '../src/refund-graph.mjs';

export function fixtureRequest(id) {
  const fixtures = loadLangGraphFixtures();
  const request = fixtures.requests.find((item) => item.id === id);
  if (!request) throw new Error(`unknown fixture request "${id}"`);
  return { fixtures, request };
}

export function makeApp(overrides = {}) {
  const fixtures = loadLangGraphFixtures();
  const app = buildRefundGraph({
    orders: fixtures.orders,
    modelScripts: fixtures.modelScripts,
    ...overrides
  });
  return { fixtures, app };
}

export { requestInput, threadConfig };

/** Run a fixture request to its first pause/completion. */
export async function start(app, request, options = {}) {
  return app.graph.invoke(requestInput(request), threadConfig(request.threadId, options));
}

/** Resume an interrupted run with a reviewer payload. */
export async function resumeWith(app, request, approval, options = {}) {
  const { Command } = await import('../src/langgraph-adapter.mjs');
  return app.graph.invoke(new Command({ resume: approval }), threadConfig(request.threadId, options));
}
