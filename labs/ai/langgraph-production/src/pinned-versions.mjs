// Dated, version-pinned snapshot for the AP-20 lab.
//
// The repository has no LangChain/LangGraph packages installed, so this lab
// ships a small adapted runtime + fake model that mirror the pinned JS API
// contract (see README "What is real vs adapted"). To run the verbatim provider
// path, install the exact versions below in a scratch project and replace the
// adapter imports with the real packages.
export const SNAPSHOT_DATE = '2026-12-24';
export const NODE_VERSION_VALIDATED = 'v22.22.1';

// npm registry metadata fetched on 2026-12-24 (dist-tags.latest and publish time).
export const PINNED_PACKAGES = Object.freeze({
  '@langchain/langgraph': { version: '1.8.2', publishedAt: '2026-12-22T15:20:05.676Z' },
  '@langchain/core': { version: '1.5.7', publishedAt: '2026-12-22T15:37:37.336Z' },
  '@langchain/langgraph-checkpoint': { version: '1.2.3', publishedAt: '2026-11-17T00:24:44.474Z' },
  langchain: { version: '1.6.14', publishedAt: '2026-12-22T15:30:10.982Z' }
});

export const PIN_SOURCES = Object.freeze([
  {
    package: '@langchain/langgraph',
    registryUrl: 'https://registry.npmjs.org/@langchain/langgraph',
    version: '1.8.2',
    publishedAt: '2026-12-22T15:20:05.676Z',
    checkedOn: SNAPSHOT_DATE
  },
  {
    package: '@langchain/core',
    registryUrl: 'https://registry.npmjs.org/@langchain/core',
    version: '1.5.7',
    publishedAt: '2026-12-22T15:37:37.336Z',
    checkedOn: SNAPSHOT_DATE
  },
  {
    package: '@langchain/langgraph-checkpoint',
    registryUrl: 'https://registry.npmjs.org/@langchain/langgraph-checkpoint',
    version: '1.2.3',
    publishedAt: '2026-11-17T00:24:44.474Z',
    checkedOn: SNAPSHOT_DATE
  },
  {
    package: 'langchain',
    registryUrl: 'https://registry.npmjs.org/langchain',
    version: '1.6.14',
    publishedAt: '2026-12-22T15:30:10.982Z',
    checkedOn: SNAPSHOT_DATE
  }
]);

// Primary documentation pages consulted on SNAPSHOT_DATE for the API contract
// and provider differences. APIs/behavior are version-sensitive; re-verify.
export const PRIMARY_DOCS = Object.freeze({
  langgraphOverview: 'https://docs.langchain.com/oss/javascript/langgraph/overview',
  langgraphInterrupts: 'https://docs.langchain.com/oss/javascript/langgraph/interrupts',
  langgraphCheckpointers: 'https://docs.langchain.com/oss/javascript/langgraph/checkpointers',
  langgraphStreaming: 'https://docs.langchain.com/oss/javascript/langgraph/streaming'
});

export const PYTHON_NOTE =
  'This lab targets the JavaScript packages above because the repository is a Node project. ' +
  'Python LangGraph mirrors the state/checkpointer/interrupt/streaming concepts (langgraph, langchain-core), ' +
  'but its PyPI versions are NOT pinned or executed here; pin and verify them separately if you use Python.';
