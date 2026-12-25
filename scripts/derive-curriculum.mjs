#!/usr/bin/env node
/**
 * Print the evidence behind Signal's curriculum map (read-only).
 * Usage: node scripts/derive-curriculum.mjs (or `npm run derive:curriculum`)
 *
 * The map (`src/data/curriculum.json`) is curated, but most of its order and
 * edges are lifted from sources that already exist:
 *   - the HLD overview's `Design Question Index` and study-path buckets;
 *   - the AI inference overview's book table and reading plan;
 *   - the LLD hub's `Worked Problems` table;
 *   - the 125 notes' 500+ internal markdown links.
 *
 * This script re-derives those signals and compares them with the map. It is
 * diagnostic only: `scripts/validate-curriculum.mjs` is the gate. Run it when
 * adding a topic, moving a design between buckets, or looking for `related`
 * edges the notes already imply.
 */
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const readText = (rel) => readFileSync(join(root, rel), 'utf8');

const DISCIPLINES = ['Basics', 'DSA', 'LLD', 'Frontend', 'HLD', 'AI', 'Career'];

// ---------------------------------------------------------------------------
// Catalog + curriculum.
// ---------------------------------------------------------------------------
const topicsSource = readText('src/data/topics.ts');
const catalog = new Map(); // id -> { category, path }
for (const match of topicsSource.matchAll(
  /\{\s*id:\s*'([^']+)',\s*title:\s*'[^']+',\s*category:\s*'([^']+)'[^\n]*?path:\s*'([^']+)'/g
)) {
  catalog.set(match[1], { category: match[2], path: match[3] });
}
if (catalog.size !== 125) {
  console.error(`Could not parse the catalog cleanly: ${catalog.size} topics (expected 125).`);
  process.exit(1);
}

const curriculum = JSON.parse(readText('src/data/curriculum.json'));
const stages = new Map(curriculum.stages.map((stage) => [stage.id, stage]));
const entries = curriculum.entries;
const entryByTopic = new Map(entries.map((entry) => [entry.topicId, entry]));
const stageOrder = (id) => stages.get(id)?.order ?? 0;
const stageOf = (topicId) => entryByTopic.get(topicId)?.stage;
const sortBySequence = (a, b) =>
  DISCIPLINES.indexOf(a.discipline) - DISCIPLINES.indexOf(b.discipline) ||
  stageOrder(a.stage) - stageOrder(b.stage) ||
  a.order - b.order;
const sequence = (stageId) => entries.filter((entry) => entry.stage === stageId).sort((a, b) => a.order - b.order);

const studioCount = entries.filter((entry) => entry.backed === 'studio').length;
const archiveEntries = entries.filter((entry) => entry.backed === 'archive');
const sourceCounts = { followups: 0, qa: 0, code: 0, prose: 0, none: 0 };
for (const entry of archiveEntries) sourceCounts[entry.practice.source] += 1;
const priorityCounts = { now: 0, next: 0, later: 0 };
for (const entry of archiveEntries) priorityCounts[entry.practice.priority] += 1;

// ---------------------------------------------------------------------------
// Hub order evidence.
// ---------------------------------------------------------------------------
function sectionLinks(relPath, startHeading) {
  const text = readText(relPath);
  const start = text.indexOf(startHeading);
  if (start === -1) return { error: `heading "${startHeading}" not found in ${relPath}` };
  let segment = text.slice(start + startHeading.length);
  const end = segment.indexOf('\n## ');
  if (end !== -1) segment = segment.slice(0, end);
  return {
    links: [...new Set([...segment.matchAll(/\]\(([^)#?]+\.md)(?:#[^)]*)?\)/g)].map((match) => match[1].split('/').pop()))],
  };
}
const withoutExt = (name) => name.replace(/\.md$/, '');
const sameSet = (a, b) => a.length === b.length && a.every((id) => b.includes(id));
const hubLines = [];

// HLD: index set + mapped study-path buckets.
{
  const { links, error } = sectionLinks('content/hld-design-problems.md', '## Design Question Index');
  const mapped = ['hld-designs-core', 'hld-designs-infra', 'hld-designs-breadth'].flatMap((stageId) =>
    sequence(stageId).map((entry) => entry.topicId)
  );
  if (error) hubLines.push(`HLD  ERROR: ${error}`);
  else {
    const listed = links.filter((name) => /^hld-design-[a-z-]+\.md$/.test(name)).map(withoutExt);
    const missingFromHub = mapped.filter((id) => !listed.includes(id));
    const extraInHub = listed.filter((id) => !mapped.includes(id));
    hubLines.push(
      `HLD  Design Question Index: ${listed.length} designs listed; map has ${mapped.length}; ` +
        `${sameSet(listed, mapped) ? 'set matches' : `set differs (missing from hub: ${missingFromHub.join(', ') || 'none'}; extra in hub: ${extraInHub.join(', ') || 'none'})`}. ` +
        `Map order follows the overview study path: ${sequence('hld-designs-core').length} core → ${sequence('hld-designs-infra').length} P0 → ${sequence('hld-designs-breadth').length} P1.`
    );
  }
}

// AI: book table order (overview first, then the 14 chapters).
{
  const { links, error } = sectionLinks('content/ai-inference-overview.md', '## How this book is organized');
  const mapped = sequence('ai-inference').map((entry) => entry.topicId);
  if (error) hubLines.push(`AI   ERROR: ${error}`);
  else {
    const listed = links.filter((name) => /^ai-inference-[a-z-]+\.md$/.test(name)).map(withoutExt);
    const expected = ['ai-inference-overview', ...listed];
    const mismatch = expected.findIndex((id, index) => mapped[index] !== id);
    hubLines.push(
      `AI   inference overview book table: ${listed.length} chapters; map has ${mapped.length} entries; ` +
        `${mismatch === -1 && mapped.length === expected.length ? 'order matches (overview first)' : `order differs at position ${mismatch + 1} (expected ${expected[mismatch] ?? '—'}, map ${mapped[mismatch] ?? '—'})`}.`
    );
  }
}

// LLD: worked-problems order.
{
  const { links, error } = sectionLinks('content/lld-problems.md', '## Worked Problems');
  const mapped = sequence('lld-worked').map((entry) => entry.topicId);
  if (error) hubLines.push(`LLD  ERROR: ${error}`);
  else {
    const listed = links.filter((name) => /^lld-[a-z-]+\.md$/.test(name)).map(withoutExt);
    hubLines.push(
      `LLD  Worked Problems table: ${listed.length} problems; map has ${mapped.length}; ` +
        `${listed.join(',') === mapped.join(',') ? 'order matches' : `order differs (hub: ${listed.join(', ')}; map: ${mapped.join(', ')})`}.`
    );
  }
}

// ---------------------------------------------------------------------------
// Link graph evidence.
// ---------------------------------------------------------------------------
const pathByBasename = new Map([...catalog].map(([id, meta]) => [meta.path.split('/').pop(), id]));
const outgoing = new Map();
const incoming = new Map();
const directedLinks = new Set();
const pairLinks = new Set();
let missingNotes = 0;
for (const [id, meta] of catalog) {
  if (!existsSync(join(root, meta.path))) {
    missingNotes += 1;
    continue;
  }
  const text = readText(meta.path);
  for (const match of text.matchAll(/\]\(([^)#?]+\.md)(?:#[^)]*)?\)/g)) {
    const target = pathByBasename.get(match[1].split('/').pop());
    if (!target || target === id) continue;
    directedLinks.add(`${id}>${target}`);
    pairLinks.add([id, target].sort().join('|'));
    if (!outgoing.has(id)) outgoing.set(id, new Set());
    outgoing.get(id).add(target);
    if (!incoming.has(target)) incoming.set(target, new Set());
    incoming.get(target).add(id);
  }
}

const mapPairs = new Set();
const mapNeighbours = new Map(entries.map((entry) => [entry.topicId, new Set()]));
for (const entry of entries) {
  for (const target of [...entry.prereqs, ...entry.related]) {
    mapPairs.add([entry.topicId, target].sort().join('|'));
    mapNeighbours.get(entry.topicId)?.add(target);
    mapNeighbours.get(target)?.add(entry.topicId);
  }
}
const linkedPairsInMap = [...mapPairs].filter((pair) => pairLinks.has(pair)).length;
const curatedPairs = mapPairs.size - linkedPairsInMap;

// Mutual note links (both notes reference each other) that the map does not
// record as either a prerequisite or a related edge.
const candidatePairs = [];
for (const pair of pairLinks) {
  const [a, b] = pair.split('|');
  if (mapPairs.has(pair)) continue;
  if (directedLinks.has(`${a}>${b}`) && directedLinks.has(`${b}>${a}`)) candidatePairs.push([a, b]);
}
candidatePairs.sort((x, y) => x.join().localeCompare(y.join()));
const crossStageCandidates = candidatePairs.filter(([a, b]) => stageOf(a) !== stageOf(b));

const orphanNotes = [...catalog.keys()].filter((id) => !(outgoing.get(id)?.size) && !(incoming.get(id)?.size));
const roots = entries.filter((entry) => entry.prereqs.length === 0 && entry.related.length === 0).map((entry) => entry.topicId);

// ---------------------------------------------------------------------------
// Source evidence: followups / qa / code claims should find a matching section.
// ---------------------------------------------------------------------------
const SOURCE_PATTERNS = {
  followups: /follow[- ]?up|pushback/i,
  qa: /question|q&a/i,
  code: /```(?:python|cpp|c\+\+|ts|typescript|java)/i,
};
const sourceChecks = [];
const sourceMismatches = [];
for (const source of Object.keys(SOURCE_PATTERNS)) {
  const claimed = archiveEntries.filter((entry) => entry.practice.source === source);
  let confirmed = 0;
  for (const entry of claimed) {
    const meta = catalog.get(entry.topicId);
    if (!meta || !existsSync(join(root, meta.path))) {
      sourceMismatches.push(`${entry.topicId}:${source} (note missing)`);
      continue;
    }
    if (SOURCE_PATTERNS[source].test(readText(meta.path))) confirmed += 1;
    else sourceMismatches.push(`${entry.topicId}:${source}`);
  }
  sourceChecks.push(`${source}: ${claimed.length} claimed, ${confirmed} confirmed, ${claimed.length - confirmed} mismatched`);
}

// ---------------------------------------------------------------------------
// Report.
// ---------------------------------------------------------------------------
const fmtList = (items) => (items.length ? items.join(', ') : 'none');
console.log('Signal curriculum derivation report (read-only evidence — the gate is npm run validate:curriculum)');
console.log('');
console.log(`Map: ${entries.length} entries / ${stages.size} stages / ${DISCIPLINES.length} disciplines; ${studioCount} studio + ${archiveEntries.length} archive.`);
console.log(`Archive practice sources: followups ${sourceCounts.followups} · qa ${sourceCounts.qa} · code ${sourceCounts.code} · prose ${sourceCounts.prose} · none ${sourceCounts.none}.`);
console.log(`Practice backlog: now ${priorityCounts.now} · next ${priorityCounts.next} · later ${priorityCounts.later}.`);
console.log(`  now (${priorityCounts.now}): ${fmtList(archiveEntries.filter((entry) => entry.practice.priority === 'now').map((entry) => entry.topicId))}`);
console.log('');
console.log('Hub evidence');
for (const line of hubLines) console.log(`  ${line}`);
console.log('');
console.log(`Link graph (${catalog.size} notes · ${directedLinks.size} directed topic links · ${pairLinks.size} unordered pairs${missingNotes ? ` · ${missingNotes} missing notes` : ''})`);
console.log(`  Map edges: ${mapPairs.size} unordered pairs (prereq + related); ${linkedPairsInMap} are backed by note links; ${curatedPairs} are curated-only.`);
console.log(`  Candidate related pairs (mutual note links not in the map): ${candidatePairs.length} total; ${crossStageCandidates.length} cross-stage:`);
for (const [a, b] of crossStageCandidates.slice(0, 20)) console.log(`    ${a} <> ${b}`);
if (crossStageCandidates.length > 20) console.log(`    … ${crossStageCandidates.length - 20} more`);
console.log(`  Notes with zero incoming and outgoing topic links: ${orphanNotes.length}`);
for (const discipline of DISCIPLINES) {
  const list = orphanNotes.filter((id) => catalog.get(id)?.category === discipline);
  if (list.length) console.log(`    ${discipline}: ${list.join(', ')}`);
}
console.log(`  Map roots with no prereq or related edge (${roots.length}): ${fmtList(roots)}`);
console.log('');
console.log('Source evidence');
for (const line of sourceChecks) console.log(`  ${line}`);
console.log(`  mismatches: ${fmtList(sourceMismatches)}`);
