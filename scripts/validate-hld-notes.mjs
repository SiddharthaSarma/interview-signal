#!/usr/bin/env node
/**
 * Editorial and link checks for the HLD real-world design notes.
 *
 * Run with `npm run validate:hld` after `npm run validate:content`.
 * This complements the content validator (catalog, note existence, backing,
 * pinned counts and split drift) by checking the editorial contract in
 * docs/hld-design-note-standard.md: section order, required requirement and
 * traceability tables, balanced code fences, and resolvable internal links.
 */
import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const topicsSource = readFileSync(join(root, 'src/data/topics.ts'), 'utf8');

const errors = [];
const warnings = [];
const fail = (message) => errors.push(message);
const warn = (message) => warnings.push(message);

// Keep this parser in step with the flat TOPIC_META object literals in
// src/data/topics.ts. The fields are required in the same order used there.
const TOPIC_RE =
  /\{\s*id:\s*'([^']+)',\s*title:\s*'([^']+)',\s*category:\s*'([^']+)',(?:\s*section:\s*'([^']+)',)?\s*path:\s*'([^']+)'/g;
const topics = [];
for (const match of topicsSource.matchAll(TOPIC_RE)) {
  topics.push({
    id: match[1],
    title: match[2],
    category: match[3],
    section: match[4] ?? null,
    path: match[5],
  });
}
if (topics.length === 0) fail('src/data/topics.ts: could not parse any TOPIC_META entries');

const REQUIRED_H2 = [
  '1. Problem Statement, Actors & Scope',
  '2. Functional Requirements',
  '3. Non-Functional Requirements',
  '4. Capacity Estimation',
  '5. API Design',
  '6. Data Model',
  '7. High-Level Architecture',
  '8. Component Deep Dives',
  '9. Distributed Systems Considerations',
  '10. Failure Scenarios & Recovery',
  '11. Security & Compliance',
  '12. Observability & Operations',
  '13. Cost Optimization',
  '14. Scalability & Evolution',
  '15. Requirement Traceability',
  '16. Interview Follow-Up Questions',
];
const TRACE_HEADER =
  '| Requirement | Architecture component | Implementation mechanism | Failure scenario | Validation |';
const NFR_HEADER = '| NFR | Metric | Target | Rationale |';
const EXPECTED_DESIGN_NOTES = 27;
const EXPECTED_REAL_WORLD_TOPICS = 29; // 27 designs + framework + overview

const realWorld = topics.filter(
  (topic) => topic.category === 'HLD' && topic.section === 'Real-World Interview Questions'
);
const designNotes = realWorld.filter(
  (topic) =>
    topic.path.startsWith('content/hld-design-') && topic.path !== 'content/hld-design-problems.md'
);

if (designNotes.length !== EXPECTED_DESIGN_NOTES) {
  fail(
    `catalog: expected ${EXPECTED_DESIGN_NOTES} HLD design notes, found ${designNotes.length}; add/remove catalog entries or update the pin`
  );
}
if (realWorld.length !== EXPECTED_REAL_WORLD_TOPICS) {
  fail(
    `catalog: expected ${EXPECTED_REAL_WORLD_TOPICS} Real-World Interview Questions topics (27 designs + framework + overview), found ${realWorld.length}`
  );
}

const catalogPaths = new Set(topics.map((topic) => topic.path));
const pathByBasename = new Map();
for (const topic of topics) {
  const base = basename(topic.path);
  if (pathByBasename.has(base)) fail(`catalog: duplicate note basename "${base}"`);
  pathByBasename.set(base, topic.path);
}

// Mirror the reader's heading slug (src/components/MarkdownViewer.tsx) so
// same-file anchors can be checked against generated heading ids.
function slugify(text) {
  return text
    .toLowerCase()
    .trim()
    .replace(/&/g, '--')
    .replace(/[^\w\s-]/g, '')
    .replace(/\s/g, '-')
    .replace(/-{3,}/g, '--');
}

function headingSlugs(text) {
  const counts = new Map();
  const slugs = new Set();
  for (const match of text.matchAll(/^#{1,6}\s+(.+)$/gm)) {
    const headingText = match[1]
      .replace(/`([^`]*)`/g, '$1')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/[*_~]/g, '')
      .trim();
    const raw = slugify(headingText) || 'section';
    const count = counts.get(raw) ?? 0;
    counts.set(raw, count + 1);
    slugs.add(count === 0 ? raw : `${raw}-${count}`);
  }
  return slugs;
}

function checkLinks(file, text, label) {
  const slugs = headingSlugs(text);
  for (const match of text.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)) {
    const rawHref = match[1].trim();
    if (!rawHref) continue;
    if (/^(https?:\/\/|mailto:)/i.test(rawHref)) continue;
    if (rawHref.startsWith('#')) {
      const anchor = rawHref.slice(1);
      if (anchor && !slugs.has(anchor)) fail(`${label}: dead same-file anchor #${anchor}`);
      continue;
    }
    const [bare] = rawHref.split('#');
    if (!bare.endsWith('.md')) continue;
    if (rawHref.includes('#')) {
      fail(`${label}: .md#fragment links are not supported by the reader: ${rawHref}`);
      continue;
    }
    const target = basename(bare);
    const catalogPath = pathByBasename.get(target);
    if (!catalogPath) fail(`${label}: internal link target is not a catalog note: ${rawHref}`);
    else if (!existsSync(join(root, catalogPath))) {
      fail(`${label}: internal link target file is missing on disk: ${rawHref}`);
    }
  }
  return slugs;
}

function checkFences(text, label) {
  const fences = [...text.matchAll(/^```/gm)].length;
  if (fences % 2 !== 0) fail(`${label}: unbalanced code fences (${fences} fence markers)`);
}

// 1. Every dedicated design note must meet the editorial contract.
for (const topic of designNotes) {
  const file = join(root, topic.path);
  if (!existsSync(file)) {
    fail(`${topic.id}: note file is missing: ${topic.path}`);
    continue;
  }
  const text = readFileSync(file, 'utf8');
  const label = relative(root, file);
  const h2 = [...text.matchAll(/^## (.+)$/gm)].map((match) => match[1].trim());

  for (let index = 0; index < REQUIRED_H2.length; index++) {
    if (h2[index] !== REQUIRED_H2[index]) {
      fail(
        `${label}: required H2 #${index + 1} is "${REQUIRED_H2[index]}", found "${h2[index] ?? '<missing>'}"`
      );
    }
  }
  if (h2.length > REQUIRED_H2.length) {
    fail(`${label}: extra H2 heading(s) after section 16: ${h2.slice(REQUIRED_H2.length).join(' | ')}`);
  }
  if (!/^# Real-World Design:/m.test(text)) fail(`${label}: H1 must start with "# Real-World Design:"`);
  if (/^## Table of Contents$/m.test(text)) fail(`${label}: hand-maintained Table of Contents is not allowed`);
  if (/^## Interview Summary/m.test(text)) {
    fail(`${label}: old "Interview Summary & Trade-Off Matrix" H2 remains outside section 8`);
  }
  if (!text.includes('### Decision and Trade-Off Matrix')) {
    fail(`${label}: missing "### Decision and Trade-Off Matrix" in section 8`);
  }
  if (!text.includes(NFR_HEADER)) fail(`${label}: missing NFR table header "${NFR_HEADER}"`);
  if (!text.includes(TRACE_HEADER)) fail(`${label}: missing exact traceability table header`);

  const traceSectionStart = text.indexOf('## 15. Requirement Traceability');
  const traceSectionEnd = text.indexOf('## 16. Interview Follow-Up Questions');
  if (traceSectionStart !== -1 && traceSectionEnd !== -1) {
    const traceBody = text.slice(traceSectionStart, traceSectionEnd);
    const traceRows = traceBody
      .split('\n')
      .filter((line) => line.startsWith('|'))
      .filter((line) => !/^\|\s*[-: |]+\|\s*$/.test(line))
      .filter((line) => !line.includes('Requirement | Architecture component'));
    if (traceRows.length < 8) fail(`${label}: traceability table has only ${traceRows.length} requirement rows`);

    const followText = text.slice(traceSectionEnd);
    // Notes format follow-ups either as numbered paragraphs ("1.", "**1."),
    // Q-numbered headings ("### Q1.") or bold prompt paragraphs ("**Q1 ...").
    const followUps = [
      ...followText.matchAll(/^(?:\*\*|###\s|\d+\.\s|-\s+\*\*)/gm),
    ].length;
    if (followUps < 5) warn(`${label}: only ${followUps} numbered follow-up questions in section 16`);
  }

  checkFences(text, label);
  checkLinks(file, text, label);
}

// 2. The framework and overview are part of the same section; check their
// internal links and fences as well.
for (const extra of [
  'content/hld-interview-framework.md',
  'content/hld-design-problems.md',
]) {
  const file = join(root, extra);
  if (!existsSync(file)) {
    fail(`missing ${extra}`);
    continue;
  }
  const text = readFileSync(file, 'utf8');
  checkFences(text, extra);
  checkLinks(file, text, extra);
}

// 3. All other archive notes must also have resolvable Markdown links and
// same-file anchors (the HLD notes above were already checked).
const alreadyChecked = new Set([
  ...designNotes.map((topic) => topic.path),
  'content/hld-interview-framework.md',
  'content/hld-design-problems.md',
]);
for (const topic of topics) {
  if (alreadyChecked.has(topic.path)) continue;
  const file = join(root, topic.path);
  if (!existsSync(file)) {
    fail(`catalog topic "${topic.id}": missing file ${topic.path}`);
    continue;
  }
  const text = readFileSync(file, 'utf8');
  checkLinks(file, text, relative(root, file));
}

// 4. No catalog path may be missing.
for (const topic of topics) {
  if (!existsSync(join(root, topic.path))) fail(`catalog topic "${topic.id}": missing file ${topic.path}`);
}

if (warnings.length) {
  console.log(`Warnings (${warnings.length}):`);
  for (const warning of warnings) console.log(`  - ${warning}`);
}
if (errors.length) {
  console.error(`HLD design-note validation failed with ${errors.length} error(s):`);
  for (const error of errors) console.error(`  - ${error}`);
  process.exit(1);
}

console.log(
  `HLD design-note validation passed: ${designNotes.length} design notes + framework + overview; ` +
    `${realWorld.length} catalog topics in the Real-World Interview Questions section; ` +
    `required H2 sections/tables/fences pass and all archive internal links/anchors resolve.`
);
console.log('Note: this validator checks editorial shape and links, not factual accuracy or Mermaid rendering.');
