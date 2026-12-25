#!/usr/bin/env node
/**
 * Validate Signal's curriculum map (`src/data/curriculum.json`).
 * Usage: node scripts/validate-curriculum.mjs (or `npm run validate:curriculum`)
 *
 * The map is the learning-path and practice-plan layer over the 125-topic
 * catalog. This gate pins its shape and keeps it honest against the existing
 * content sources:
 *
 *  - 125 entries (one per catalog topic, no extras), 29 stages, shelf-order
 *    category counts (3/10/7/10/42/52/1) and the HLD/AI section counts
 *    (13/29; 2/4/4/6/5/15/4/12);
 *  - stage registry: known disciplines/tracks, contiguous stage and entry
 *    orders, per-discipline stage counts;
 *  - `backed` matches the real lesson/bank backing (`studio` 21 = 19 + 2;
 *    `archive` 104), and studio targets are pinned to `lesson`/`bank` with
 *    priority `done`;
 *  - prerequisite edges resolve, stay acyclic, and never point later than the
 *    dependent within the same track; `related` is symmetric and disjoint
 *    from prerequisites;
 *  - the HLD overview `Design Question Index` still lists exactly the 27
 *    mapped designs; the AI inference overview table lists the 14 chapters in
 *    the mapped order; the LLD `Worked Problems` hub lists the four mapped
 *    problems in order.
 *
 * The validator does not judge the editorial choices (which topic is `now`,
 * which edge is a prerequisite); it keeps the map internally consistent and
 * anchored to the prose. `scripts/derive-curriculum.mjs` prints the evidence
 * behind those links and the hub orders.
 */
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const errors = [];
const warnings = [];
const fail = (msg) => errors.push(msg);
const warn = (msg) => warnings.push(msg);

const readText = (rel) => readFileSync(join(root, rel), 'utf8');
const readJson = (rel) => {
  try {
    return JSON.parse(readText(rel));
  } catch (err) {
    fail(`${rel}: invalid JSON — ${err.message}`);
    return null;
  }
};

const DISCIPLINES = ['Basics', 'DSA', 'LLD', 'Frontend', 'HLD', 'AI', 'Career'];
const TRACKS = ['dsa', 'lld', 'hld', 'ai', 'frontend'];
const DISCIPLINE_TRACK = {
  Basics: null,
  DSA: 'dsa',
  LLD: 'lld',
  Frontend: 'frontend',
  HLD: 'hld',
  AI: 'ai',
  Career: null,
};

// Pinned map shape — intentional growth bumps these alongside the content.
const EXPECTED_ENTRIES = 125;
const EXPECTED_STAGES = 29;
const EXPECTED_STUDIO = 21;
const EXPECTED_ARCHIVE = 104;
const EXPECTED_CATEGORY_COUNTS = { Basics: 3, DSA: 10, LLD: 7, Frontend: 10, HLD: 42, AI: 52, Career: 1 };
const EXPECTED_TRACK_COUNTS = { dsa: 10, lld: 7, hld: 42, ai: 52, frontend: 10 };
const EXPECTED_STAGE_COUNTS = { Basics: 2, DSA: 5, LLD: 3, Frontend: 4, HLD: 5, AI: 9, Career: 1 };
const EXPECTED_SECTION_COUNTS = {
  HLD: { 'Fundamentals & Building Blocks': 13, 'Real-World Interview Questions': 29 },
  AI: {
    'Start Here': 2,
    'Foundations: Math, Data & Classical ML': 4,
    'Model Foundations': 4,
    'LLM Apps & Agents': 6,
    'Quality & Production': 5,
    'Learning: AI Inference Infra': 15,
    'Interview Practice': 4,
    'Specialist Tracks': 12,
  },
};
const EXPECTED_STAGE_ENTRY_COUNTS = {
  'hld-designs-core': 10,
  'hld-designs-infra': 8,
  'hld-designs-breadth': 9,
  'ai-math-data': 4,
  'ai-eval-primer': 2,
  'ai-inference': 15,
  'ai-specialists': 12,
  'lld-worked': 4,
};
const EXPECTED_HUB_COUNTS = { hldDesigns: 27, aiChapters: 14, lldProblems: 4 };

const TARGETS = new Set(['reference', 'cards', 'drill', 'lesson', 'bank']);
const PRIORITIES = new Set(['done', 'now', 'next', 'later']);
const SOURCES = new Set(['studio', 'followups', 'qa', 'code', 'prose', 'none']);
const BACKINGS = new Set(['studio', 'archive']);
const STAGE_KEYS = ['id', 'discipline', 'track', 'order', 'title', 'summary'];
const ENTRY_KEYS = ['topicId', 'discipline', 'track', 'stage', 'order', 'prereqs', 'related', 'practice', 'backed'];
const PRACTICE_KEYS = ['target', 'priority', 'source'];

function checkKeys(obj, keys, label) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    fail(`${label}: expected an object`);
    return false;
  }
  const present = Object.keys(obj);
  const unknown = present.filter((key) => !keys.includes(key));
  const missing = keys.filter((key) => !(key in obj));
  if (unknown.length) fail(`${label}: unknown key(s): ${unknown.join(', ')}`);
  if (missing.length) fail(`${label}: missing key(s): ${missing.join(', ')}`);
  return unknown.length === 0 && missing.length === 0;
}

const isNonEmptyString = (value) => typeof value === 'string' && value.trim().length > 0;
const isPositiveInt = (value) => Number.isInteger(value) && value >= 1;

// ---------------------------------------------------------------------------
// 1. Catalog + actual backing (the map must agree with the shelf and studio).
// ---------------------------------------------------------------------------
const topicsSource = readText('src/data/topics.ts');
const catalog = new Map(); // id -> { category, section? }
for (const match of topicsSource.matchAll(
  /\{\s*id:\s*'([^']+)',\s*title:\s*'[^']+',\s*category:\s*'([^']+)'(?:,\s*section:\s*'([^']+)')?/g
)) {
  const [, id, category, section] = match;
  if (catalog.has(id)) fail(`src/data/topics.ts: duplicate catalog topic "${id}"`);
  if (!DISCIPLINES.includes(category)) fail(`src/data/topics.ts: topic "${id}" has unknown category "${category}"`);
  catalog.set(id, { category, section: section ?? null });
}
if (catalog.size !== EXPECTED_ENTRIES) {
  fail(`src/data/topics.ts: parsed ${catalog.size} topics, expected ${EXPECTED_ENTRIES}`);
}
// Section membership: HLD and AI are the only sectioned disciplines; pin the
// section totals so a topic moved between sections (or a section dropped)
// fails instead of silently drifting the Library counts.
const sectionCounts = new Map();
for (const [id, meta] of catalog) {
  const expectedSections = EXPECTED_SECTION_COUNTS[meta.category];
  if (!expectedSections) {
    if (meta.section) fail(`src/data/topics.ts: topic "${id}" (${meta.category}) has section "${meta.section}", but ${meta.category} is not sectioned`);
    continue;
  }
  if (!meta.section || !(meta.section in expectedSections)) {
    fail(`src/data/topics.ts: topic "${id}" (${meta.category}) has ${meta.section ? `unknown section "${meta.section}"` : 'no section'}`);
    continue;
  }
  const key = `${meta.category}|${meta.section}`;
  sectionCounts.set(key, (sectionCounts.get(key) ?? 0) + 1);
}
for (const [discipline, sections] of Object.entries(EXPECTED_SECTION_COUNTS)) {
  for (const [section, expected] of Object.entries(sections)) {
    const actual = sectionCounts.get(`${discipline}|${section}`) ?? 0;
    if (actual !== expected) fail(`section count: ${discipline} / "${section}" has ${actual} topics, expected ${expected}`);
  }
}

const trackDoc = readJson('src/content/tracks.json');
const trackMeta = Array.isArray(trackDoc?.tracks) ? trackDoc.tracks : [];
const lessonBacked = new Set();
for (const track of trackMeta) {
  const file = `src/content/tracks/${track.id}.json`;
  if (!existsSync(join(root, file))) {
    fail(`${file}: missing track file (referenced by src/content/tracks.json)`);
    continue;
  }
  const doc = readJson(file);
  for (const lesson of doc?.lessons ?? []) {
    // A topic may carry more than one lesson (`arrays` has two); backing is a set.
    if (isNonEmptyString(lesson?.topicId)) lessonBacked.add(lesson.topicId);
  }
}

const bankDoc = readJson('src/content/questions.generated.json');
const bankBacked = new Set();
for (const question of bankDoc?.questions ?? []) {
  if (isNonEmptyString(question?.sourceTopicId)) bankBacked.add(question.sourceTopicId);
}
for (const topicId of bankBacked) {
  if (lessonBacked.has(topicId)) {
    fail(`topic "${topicId}" is both lesson-backed and bank-backed (the map expects exactly one backing)`);
  }
}
const studioBacked = new Set([...lessonBacked, ...bankBacked]);
const archiveBacked = new Set([...catalog.keys()].filter((id) => !studioBacked.has(id)));
if (studioBacked.size !== EXPECTED_STUDIO) {
  fail(`studio backing: ${studioBacked.size} topics, expected ${EXPECTED_STUDIO}`);
}
if (archiveBacked.size !== EXPECTED_ARCHIVE) {
  fail(`archive backing: ${archiveBacked.size} topics, expected ${EXPECTED_ARCHIVE}`);
}
for (const id of studioBacked) {
  if (!catalog.has(id)) fail(`studio backing references unknown catalog topic "${id}"`);
}

// ---------------------------------------------------------------------------
// 2. Load and check the map top-level shape.
// ---------------------------------------------------------------------------
const data = readJson('src/data/curriculum.json');
const stages = Array.isArray(data?.stages) ? data.stages : [];
const entries = Array.isArray(data?.entries) ? data.entries : [];
if (!data || typeof data !== 'object') {
  console.error('Curriculum validation failed: src/data/curriculum.json could not be read.');
  process.exit(1);
}
checkKeys(data, ['stages', 'entries'], 'src/data/curriculum.json');

// ---------------------------------------------------------------------------
// 3. Stage registry.
// ---------------------------------------------------------------------------
const stageById = new Map();
const stagesByDiscipline = new Map(DISCIPLINES.map((discipline) => [discipline, []]));
for (const [index, stage] of stages.entries()) {
  const label = `stages[${index}] (${stage?.id ?? '?'})`;
  if (!checkKeys(stage, STAGE_KEYS, label)) continue;
  const { id, discipline, track, order, title, summary } = stage;
  if (!isNonEmptyString(id)) fail(`${label}: id must be a non-empty string`);
  if (stageById.has(id)) fail(`${label}: duplicate stage id "${id}"`);
  if (!DISCIPLINES.includes(discipline)) fail(`${label}: unknown discipline "${discipline}"`);
  if (track !== null && !TRACKS.includes(track)) fail(`${label}: track must be one of ${TRACKS.join('|')} or null`);
  if (DISCIPLINE_TRACK[discipline] !== track) {
    fail(`${label}: discipline "${discipline}" must use track ${DISCIPLINE_TRACK[discipline] === null ? 'null' : `"${DISCIPLINE_TRACK[discipline]}"`} (got ${track === null ? 'null' : `"${track}"`})`);
  }
  if (!isPositiveInt(order)) fail(`${label}: order must be a positive integer`);
  if (!isNonEmptyString(title)) fail(`${label}: title is required`);
  if (!isNonEmptyString(summary) || summary.length < 20) fail(`${label}: summary must be a non-empty sentence (>= 20 chars)`);
  if (isNonEmptyString(id) && !stageById.has(id)) {
    stageById.set(id, stage);
    if (stagesByDiscipline.has(discipline)) stagesByDiscipline.get(discipline).push(stage);
  }
}
if (stages.length !== EXPECTED_STAGES) {
  fail(`stage registry: ${stages.length} stages, expected ${EXPECTED_STAGES}`);
}
for (const [discipline, expectedCount] of Object.entries(EXPECTED_STAGE_COUNTS)) {
  const list = stagesByDiscipline.get(discipline) ?? [];
  if (list.length !== expectedCount) {
    fail(`stage registry: ${discipline} has ${list.length} stages, expected ${expectedCount}`);
  }
  const orders = list.map((stage) => stage.order).sort((a, b) => a - b);
  for (const [index, order] of orders.entries()) {
    if (order !== index + 1) {
      fail(`stage registry: ${discipline} stage orders must be contiguous 1..${list.length} (got ${orders.join(', ')})`);
      break;
    }
  }
}
// Stages array should be in shelf order (discipline, then order) so diffs stay stable.
for (let i = 1; i < stages.length; i += 1) {
  const previous = stages[i - 1];
  const current = stages[i];
  const previousKey = [DISCIPLINES.indexOf(previous?.discipline), previous?.order ?? 0];
  const currentKey = [DISCIPLINES.indexOf(current?.discipline), current?.order ?? 0];
  if (previousKey[0] > currentKey[0] || (previousKey[0] === currentKey[0] && previousKey[1] >= currentKey[1])) {
    fail(`stage registry: stages must be ordered by discipline (shelf order) then stage order — check "${previous?.id}" then "${current?.id}"`);
    break;
  }
}

// ---------------------------------------------------------------------------
// 4. Entries.
// ---------------------------------------------------------------------------
if (entries.length !== EXPECTED_ENTRIES) {
  fail(`curriculum entries: ${entries.length} entries, expected ${EXPECTED_ENTRIES}`);
}

const entryByTopic = new Map();
const entriesByStage = new Map();
const categoryCounts = new Map(DISCIPLINES.map((discipline) => [discipline, 0]));
const trackCounts = new Map(TRACKS.map((track) => [track, 0]));

for (const [index, entry] of entries.entries()) {
  const label = `entries[${index}] (${entry?.topicId ?? '?'})`;
  if (!checkKeys(entry, ENTRY_KEYS, label)) continue;
  const { topicId, discipline, track, stage, order, prereqs, related, practice, backed } = entry;

  if (!isNonEmptyString(topicId) || !catalog.has(topicId)) {
    fail(`${label}: topicId must name a catalog topic (from src/data/topics.ts)`);
    continue;
  }
  if (entryByTopic.has(topicId)) {
    fail(`${label}: duplicate entry for topic "${topicId}"`);
    continue;
  }
  entryByTopic.set(topicId, entry);

  if (catalog.get(topicId)?.category !== discipline) {
    fail(`${label}: discipline "${discipline}" does not match catalog category "${catalog.get(topicId)?.category}"`);
  }
  if (discipline === 'Basics' || discipline === 'Career') {
    if (track !== null) fail(`${label}: "${discipline}" topics have no guided track; track must be null`);
  } else if (track !== DISCIPLINE_TRACK[discipline]) {
    fail(`${label}: track must be "${DISCIPLINE_TRACK[discipline]}" for discipline "${discipline}"`);
  }
  const stageMeta = stageById.get(stage);
  if (!stageMeta) {
    fail(`${label}: unknown stage "${stage}"`);
  } else {
    if (stageMeta.discipline !== discipline) fail(`${label}: stage "${stage}" belongs to ${stageMeta.discipline}, not ${discipline}`);
    if (stageMeta.track !== track) fail(`${label}: stage "${stage}" uses track ${stageMeta.track === null ? 'null' : `"${stageMeta.track}"`}, not ${track === null ? 'null' : `"${track}"`}`);
  }

  if (!isPositiveInt(order)) fail(`${label}: order must be a positive integer`);
  const stageKey = isNonEmptyString(stage) ? stage : '__unknown__';
  if (!entriesByStage.has(stageKey)) entriesByStage.set(stageKey, []);
  entriesByStage.get(stageKey).push(entry);

  for (const key of ['prereqs', 'related']) {
    const value = entry[key];
    if (!Array.isArray(value) || value.some((item) => !isNonEmptyString(item))) {
      fail(`${label}: ${key} must be an array of topic ids`);
      continue;
    }
    if (new Set(value).size !== value.length) fail(`${label}: ${key} contains duplicates`);
    for (const target of value) {
      if (target === topicId) fail(`${label}: ${key} cannot reference itself`);
      if (!catalog.has(target)) fail(`${label}: ${key} references unknown topic "${target}"`);
    }
  }
  if (Array.isArray(prereqs) && Array.isArray(related)) {
    const overlap = prereqs.filter((id) => related.includes(id));
    if (overlap.length) {
      fail(`${label}: topic(s) listed in both prereqs and related: ${overlap.join(', ')} — pick one relationship`);
    }
  }

  if (!checkKeys(practice, PRACTICE_KEYS, `${label}.practice`)) continue;
  if (!TARGETS.has(practice.target)) fail(`${label}: unknown practice.target "${practice.target}"`);
  if (!PRIORITIES.has(practice.priority)) fail(`${label}: unknown practice.priority "${practice.priority}"`);
  if (!SOURCES.has(practice.source)) fail(`${label}: unknown practice.source "${practice.source}"`);

  if (!BACKINGS.has(backed)) {
    fail(`${label}: backed must be "studio" or "archive"`);
    continue;
  }
  const actuallyStudio = studioBacked.has(topicId);
  if (backed === 'studio' && !actuallyStudio) {
    fail(`${label}: backed "studio" but the topic has no lesson or bank backing`);
  } else if (backed === 'archive' && actuallyStudio) {
    fail(`${label}: backed "archive" but the topic is studio-backed (${lessonBacked.has(topicId) ? 'lesson' : 'bank'})`);
  }

  if (backed === 'studio') {
    const expectedTarget = lessonBacked.has(topicId) ? 'lesson' : 'bank';
    if (practice.target !== expectedTarget) {
      fail(`${label}: studio topic must use practice.target "${expectedTarget}" (got "${practice.target}")`);
    }
    if (practice.priority !== 'done') fail(`${label}: studio topic must use practice.priority "done" (got "${practice.priority}")`);
    if (practice.source !== 'studio') fail(`${label}: studio topic must use practice.source "studio" (got "${practice.source}")`);
  } else {
    if (practice.target === 'bank') fail(`${label}: archive topic cannot use practice.target "bank" (the bank is AI-only and studio-backed)`);
    if (practice.priority === 'done') fail(`${label}: archive topic cannot use practice.priority "done" (only studio-backed topics are in the loop)`);
    if (practice.source === 'studio') fail(`${label}: archive topic cannot use practice.source "studio"`);
  }

  categoryCounts.set(discipline, (categoryCounts.get(discipline) ?? 0) + 1);
  if (track !== null) trackCounts.set(track, (trackCounts.get(track) ?? 0) + 1);
}

for (const topicId of catalog.keys()) {
  if (!entryByTopic.has(topicId)) fail(`curriculum is missing catalog topic "${topicId}"`);
}
for (const topicId of entryByTopic.keys()) {
  if (!catalog.has(topicId)) fail(`curriculum entry "${topicId}" is not in the catalog`);
}

for (const [discipline, expected] of Object.entries(EXPECTED_CATEGORY_COUNTS)) {
  const actual = categoryCounts.get(discipline) ?? 0;
  if (actual !== expected) fail(`discipline count: ${discipline} has ${actual} entries, expected ${expected}`);
}
for (const [track, expected] of Object.entries(EXPECTED_TRACK_COUNTS)) {
  const actual = trackCounts.get(track) ?? 0;
  if (actual !== expected) fail(`track count: ${track} has ${actual} entries, expected ${expected}`);
}
for (const [stageId, expected] of Object.entries(EXPECTED_STAGE_ENTRY_COUNTS)) {
  const actual = entriesByStage.get(stageId)?.length ?? 0;
  if (!stageById.has(stageId)) fail(`expected stage "${stageId}" is not defined`);
  if (actual !== expected) fail(`stage entries: ${stageId} has ${actual}, expected ${expected}`);
}
for (const stageId of stageById.keys()) {
  const list = entriesByStage.get(stageId) ?? [];
  if (list.length === 0) fail(`stage "${stageId}" has no entries`);
  const orders = list.map((entry) => entry.order).sort((a, b) => a - b);
  for (const [index, order] of orders.entries()) {
    if (order !== index + 1) {
      fail(`stage "${stageId}" entry orders must be contiguous 1..${list.length} (got ${orders.join(', ')})`);
      break;
    }
  }
}

// Entries array in shelf order (discipline, stage order, entry order) for stable diffs.
for (let i = 1; i < entries.length; i += 1) {
  const previous = entries[i - 1];
  const current = entries[i];
  if (!previous || !current || !previous.topicId || !current.topicId) continue;
  const previousKey = [
    DISCIPLINES.indexOf(previous.discipline),
    stageById.get(previous.stage)?.order ?? 0,
    previous.order ?? 0,
  ];
  const currentKey = [
    DISCIPLINES.indexOf(current.discipline),
    stageById.get(current.stage)?.order ?? 0,
    current.order ?? 0,
  ];
  const previousBeforeCurrent =
    previousKey[0] < currentKey[0] ||
    (previousKey[0] === currentKey[0] && previousKey[1] < currentKey[1]) ||
    (previousKey[0] === currentKey[0] && previousKey[1] === currentKey[1] && previousKey[2] < currentKey[2]);
  if (!previousBeforeCurrent) {
    fail(`entries must be ordered by discipline (shelf order), stage order then entry order — check "${previous.topicId}" then "${current.topicId}"`);
    break;
  }
}

// ---------------------------------------------------------------------------
// 5. Prerequisite ordering + acyclicity; related symmetry.
// ---------------------------------------------------------------------------
const trackPosition = new Map();
for (const track of TRACKS) {
  const seq = entries
    .filter((entry) => entry.track === track)
    .sort((a, b) => {
      const stageDelta = (stageById.get(a.stage)?.order ?? 0) - (stageById.get(b.stage)?.order ?? 0);
      return stageDelta !== 0 ? stageDelta : a.order - b.order;
    });
  for (const [index, entry] of seq.entries()) {
    trackPosition.set(entry.topicId, { track, index });
  }
}

for (const entry of entries) {
  if (!entry || !isNonEmptyString(entry.topicId) || !Array.isArray(entry.prereqs)) continue;
  const position = trackPosition.get(entry.topicId);
  for (const prereq of entry.prereqs) {
    if (!catalog.has(prereq)) continue;
    const prereqPosition = trackPosition.get(prereq);
    if (position && prereqPosition && prereqPosition.track === position.track && prereqPosition.index >= position.index) {
      fail(
        `prereq order: "${entry.topicId}" (${entry.track}) lists "${prereq}" as a prereq, but "${prereq}" comes at or after it in the track`
      );
    }
  }
}

const prereqsByTopic = new Map(entries.map((entry) => [entry.topicId, Array.isArray(entry.prereqs) ? entry.prereqs : []]));
const color = new Map();
const stack = [];
let cycle = null;
function findCycle(topicId) {
  color.set(topicId, 1);
  stack.push(topicId);
  for (const prereq of prereqsByTopic.get(topicId) ?? []) {
    if (!catalog.has(prereq)) continue;
    if (color.get(prereq) === 1) {
      const start = stack.indexOf(prereq);
      cycle = [...stack.slice(start), prereq];
      return true;
    }
    if (!color.get(prereq) && findCycle(prereq)) return true;
  }
  stack.pop();
  color.set(topicId, 2);
  return false;
}
for (const topicId of prereqsByTopic.keys()) {
  if (!color.get(topicId) && findCycle(topicId)) break;
}
if (cycle) fail(`prereq graph has a cycle: ${cycle.join(' → ')}`);

for (const entry of entries) {
  if (!entry || !isNonEmptyString(entry.topicId) || !Array.isArray(entry.related)) continue;
  for (const target of entry.related) {
    if (!catalog.has(target)) continue;
    const reverse = entryByTopic.get(target);
    if (!reverse || !Array.isArray(reverse.related) || !reverse.related.includes(entry.topicId)) {
      fail(`related must be symmetric: "${entry.topicId}" lists "${target}", but "${target}" does not list "${entry.topicId}"`);
    }
  }
}

// ---------------------------------------------------------------------------
// 6. Hub cross-checks: the prose ordering the map lifts must still agree.
// ---------------------------------------------------------------------------
function sectionLinks(relPath, startHeading, endAtNextH2 = true) {
  const text = readText(relPath);
  const start = text.indexOf(startHeading);
  if (start === -1) {
    fail(`${relPath}: could not find heading "${startHeading}"`);
    return null;
  }
  let segment = text.slice(start + startHeading.length);
  if (endAtNextH2) {
    const end = segment.indexOf('\n## ');
    if (end !== -1) segment = segment.slice(0, end);
  }
  return [...segment.matchAll(/\]\(([^)#?]+\.md)(?:#[^)]*)?\)/g)].map((match) => match[1].split('/').pop());
}

function uniqueOrder(list) {
  return [...new Set(list)];
}

function stageSequence(stageId) {
  return entries
    .filter((entry) => entry.stage === stageId)
    .sort((a, b) => a.order - b.order)
    .map((entry) => entry.topicId);
}

// HLD: the Design Question Index must list exactly the 27 mapped design notes.
{
  const links = sectionLinks('content/hld-design-problems.md', '## Design Question Index');
  if (links) {
    const designLinks = uniqueOrder(links.filter((name) => /^hld-design-[a-z-]+\.md$/.test(name))).map((name) => name.replace(/\.md$/, ''));
    const mappedDesigns = [...stageSequence('hld-designs-core'), ...stageSequence('hld-designs-infra'), ...stageSequence('hld-designs-breadth')];
    if (designLinks.length !== EXPECTED_HUB_COUNTS.hldDesigns) {
      fail(`HLD hub: Design Question Index lists ${designLinks.length} design notes, expected ${EXPECTED_HUB_COUNTS.hldDesigns}`);
    }
    if (mappedDesigns.length !== EXPECTED_HUB_COUNTS.hldDesigns) {
      fail(`curriculum: HLD design stages map ${mappedDesigns.length} designs, expected ${EXPECTED_HUB_COUNTS.hldDesigns}`);
    }
    const hubSet = new Set(designLinks);
    const mappedSet = new Set(mappedDesigns);
    for (const id of mappedDesigns) if (!hubSet.has(id)) fail(`HLD hub: mapped design "${id}" is missing from the Design Question Index`);
    for (const id of designLinks) if (!mappedSet.has(id)) fail(`HLD hub: index lists "${id}", which is not mapped to an HLD design stage`);
  }
}

// AI inference: the overview table must list the 14 chapters in mapped order (after the overview).
{
  const links = sectionLinks('content/ai-inference-overview.md', '## How this book is organized');
  if (links) {
    const chapterLinks = uniqueOrder(links.filter((name) => /^ai-inference-[a-z-]+\.md$/.test(name))).map((name) => name.replace(/\.md$/, ''));
    const mapped = stageSequence('ai-inference');
    if (chapterLinks.length !== EXPECTED_HUB_COUNTS.aiChapters) {
      fail(`AI overview: book table lists ${chapterLinks.length} inference chapters, expected ${EXPECTED_HUB_COUNTS.aiChapters}`);
    }
    if (mapped.length !== EXPECTED_STAGE_ENTRY_COUNTS['ai-inference']) {
      fail(`curriculum: ai-inference stage has ${mapped.length} entries, expected ${EXPECTED_STAGE_ENTRY_COUNTS['ai-inference']}`);
    }
    const expected = ['ai-inference-overview', ...chapterLinks];
    const mismatches = expected.map((id, index) => ({ id, actual: mapped[index] })).filter((item) => item.id !== item.actual);
    if (mapped.length !== expected.length || mismatches.length) {
      fail(
        `AI overview order and curriculum ai-inference order disagree: expected [${expected.join(', ')}], got [${mapped.join(', ')}]`
      );
    }
  }
}

// LLD: the Worked Problems hub must list the four problems in mapped order.
{
  const links = sectionLinks('content/lld-problems.md', '## Worked Problems');
  if (links) {
    const problemLinks = uniqueOrder(links.filter((name) => /^lld-[a-z-]+\.md$/.test(name))).map((name) => name.replace(/\.md$/, ''));
    const mapped = stageSequence('lld-worked');
    if (problemLinks.length !== EXPECTED_HUB_COUNTS.lldProblems) {
      fail(`LLD hub: Worked Problems lists ${problemLinks.length} problems, expected ${EXPECTED_HUB_COUNTS.lldProblems}`);
    }
    if (mapped.join(',') !== problemLinks.join(',')) {
      fail(`LLD hub order and curriculum lld-worked order disagree: hub [${problemLinks.join(', ')}], map [${mapped.join(', ')}]`);
    }
  }
}

// ---------------------------------------------------------------------------
// Report.
// ---------------------------------------------------------------------------
if (warnings.length) {
  console.log(`Warnings (${warnings.length}):`);
  for (const warning of warnings) console.log(`  - ${warning}`);
}
if (errors.length) {
  console.error(`Curriculum map validation failed with ${errors.length} error(s):`);
  for (const error of errors) console.error(`  - ${error}`);
  process.exit(1);
}

const priorityCounts = { now: 0, next: 0, later: 0, done: 0 };
const targetCounts = { reference: 0, cards: 0, drill: 0, lesson: 0, bank: 0 };
for (const entry of entries) {
  priorityCounts[entry.practice.priority] += 1;
  targetCounts[entry.practice.target] += 1;
}
const relatedPairs = entries.reduce((sum, entry) => sum + entry.related.length, 0) / 2;
console.log(
  `Curriculum map validation passed: ${entries.length} entries across ${DISCIPLINES.length} disciplines / ${stages.length} stages; ` +
    `${studioBacked.size} studio (${lessonBacked.size} lesson + ${bankBacked.size} bank) + ${archiveBacked.size} archive; ` +
    `backlog now/next/later = ${priorityCounts.now}/${priorityCounts.next}/${priorityCounts.later}; ` +
    `targets reference/cards/drill/lesson/bank = ${targetCounts.reference}/${targetCounts.cards}/${targetCounts.drill}/${targetCounts.lesson}/${targetCounts.bank}; ` +
    `${relatedPairs} related pairs; hub agreements: HLD ${EXPECTED_HUB_COUNTS.hldDesigns} designs, AI ${EXPECTED_HUB_COUNTS.aiChapters} chapters + overview, LLD ${EXPECTED_HUB_COUNTS.lldProblems} problems.`
);
