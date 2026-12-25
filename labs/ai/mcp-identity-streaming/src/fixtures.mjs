// Deterministic JSON fixtures, loaded once per process. All fixture data is
// synthetic and labeled "simulated": true; no real credentials or network.
import fs from 'node:fs';

function load(name) {
  return JSON.parse(fs.readFileSync(new URL(`../fixtures/${name}`, import.meta.url), 'utf8'));
}

export const identityFixture = load('identity.json');
export const ticketsFixture = load('tickets.json');
export const workspaceFixture = load('workspace.json');
export const toolCatalogFixture = load('tool-catalog.json');
export const reportsFixture = load('reports.json');
export const samplingFixture = load('sampling.json');
export const userDecisionsFixture = load('user-decisions.json');
