#!/usr/bin/env node
/**
 * Validate Signal's structured learning content.
 * Usage: node scripts/validate-content.mjs
 */
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const contentDir = join(root, 'src/content');

const errors = [];
const warnings = [];
const fail = (msg) => errors.push(msg);
const warn = (msg) => warnings.push(msg);

const readJson = (path) => {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (err) {
    fail(`${path.replace(root + '/', '')}: invalid JSON — ${err.message}`);
    return null;
  }
};

// ---------------------------------------------------------------------------
// Reference catalog — parsed from src/data/topics.ts (the source of truth).
//
// HYBRID SHELF: all 125 deep-dive topics are catalogued. 21 are
// studio-backed (19 lesson-backed covering 20 lessons + 2 AI bank-backed) and
// keep the structured reference reader; the other 104 are archive-only and open
// their original full notes. Every topic's archive markdown note must exist.
// ---------------------------------------------------------------------------
const topicsSource = readFileSync(join(root, 'src/data/topics.ts'), 'utf8');
const EXPECTED_CATEGORIES = ['Basics', 'DSA', 'LLD', 'Frontend', 'HLD', 'AI', 'Career'];
const EXPECTED_SECTION_ORDER = {
  HLD: ['Fundamentals & Building Blocks', 'Real-World Interview Questions'],
  AI: [
    'Start Here',
    'Foundations: Math, Data & Classical ML',
    'Model Foundations',
    'LLM Apps & Agents',
    'Quality & Production',
    'Learning: AI Inference Infra',
    'Interview Practice',
    'Specialist Tracks',
  ],
};
// The reference catalog, its archive notes and its studio backing are a fixed set.
// These counts are asserted so partial or hand-edited content fails loudly instead
// of silently drifting.
const EXPECTED_REFERENCE_TOPICS = 125;
const EXPECTED_STUDIO_TOPICS = 21;
const EXPECTED_LESSON_BACKED_TOPICS = 19;
const EXPECTED_BANK_BACKED_TOPICS = 2;
const EXPECTED_ARCHIVE_BACKED_TOPICS = 104;
// Full-notes archive inventory: 122 content/*.md + graphs/graph-notes.md + 2 AI bank sources.
const EXPECTED_ARCHIVE_CONTENT_NOTES = 122;
const EXPECTED_ARCHIVE_GRAPH_NOTES = 1;
const EXPECTED_ARCHIVE_BANK_NOTES = 2;
const EXPECTED_ARCHIVE_GRAPH_PATH = 'graphs/graph-notes.md';
// The two bank topics' notes live in scripts/sources (extractor input AND full notes);
// there are no duplicate content/ copies of them.
const EXPECTED_BANK_TOPIC_PATHS = {
  'ai-interview-questions': 'scripts/sources/ai-interview-questions.md',
  'ai-production-questions': 'scripts/sources/ai-production-interview-questions.md',
};
// Exact studio-backed id set (19 lesson-backed + 2 bank-backed). Any catalog topic
// not in this set must be archive-only (and vice versa): the split cannot drift.
const EXPECTED_STUDIO_TOPIC_IDS = [
  'ai-data-centric',
  'arrays',
  'binary-search',
  'dynamic-programming',
  'solid-principles',
  'oop',
  'lld-rate-limiter',
  'hld-process',
  'hld-caching',
  'hld-cap',
  'hld-messaging',
  'ai-rag',
  'ai-evaluation',
  'ai-agents-workflows',
  'ai-inference-life-of-a-call',
  'ai-inference-kv-cache',
  'ai-interview-questions',
  'ai-production-questions',
  'autocomplete',
  'newsfeed',
  'google-docs',
];
const EXPECTED_BANK_QUESTION_COUNTS = {
  'ai-interview-questions': 62,
  'ai-production-questions': 28,
};
const EXPECTED_LESSONS = 20;
const EXPECTED_AUTHORED_QUESTIONS = 40;
const EXPECTED_BANK_QUESTIONS = 90;
const EXPECTED_CARDS = 117;
const EXPECTED_UNIQUE_QUESTION_IDS = 130;
/** Matches a reference to a markdown file such as `[RAG](ai-rag.md)`. */
const MARKDOWN_FILE_REF = /\.md\b/i;

// Exact key allow-lists: content JSON is hand-authored or generated, so a misspelled
// or unknown key (e.g. `promse`, `relatdReading`) would silently drop rendered content.
// Runtime-only fields (`origin`, `collection`, `trackId`, `lessonId`, ...) are added
// in src/studio/content.ts and must not appear in the JSON files.
const TOPIC_KEYS = new Set(['id', 'title', 'category', 'section', 'path', 'badge', 'description']);
const LESSON_KEYS = new Set([
  'id',
  'topicId',
  'title',
  'kicker',
  'promise',
  'minutes',
  'level',
  'mentalModel',
  'sections',
  'lens',
  'check',
  'cards',
  'questions',
]);
const SECTION_KEYS = new Set(['kicker', 'title', 'body', 'bullets', 'callout', 'visual']);
const VISUAL_KEYS = {
  chain: new Set(['kind', 'title', 'steps', 'caption']),
  steps: new Set(['kind', 'title', 'items']),
  compare: new Set(['kind', 'title', 'left', 'right', 'caption']),
  formula: new Set(['kind', 'title', 'expression', 'caption', 'legend']),
  code: new Set(['kind', 'title', 'language', 'code', 'caption']),
};
const STEP_ITEM_KEYS = new Set(['label', 'text']);
const COMPARE_SIDE_KEYS = new Set(['label', 'items']);
const FORMULA_LEGEND_KEYS = new Set(['symbol', 'meaning']);
const CALLOUT_KEYS = new Set(['kind', 'title', 'text']);
const LENS_KEYS = new Set(['questionId', 'why', 'listenFor', 'skeleton', 'trap']);
const CHECK_KEYS = new Set(['prompt', 'options', 'answer', 'explanation']);
const CARD_KEYS = new Set(['front', 'back']);
// Authored questions may carry the shared optional RawQuestion fields, including
// the RP-02 taxonomy/family metadata (optional/derived for authored questions),
// but not the bank-only metadata; bank questions also carry
// sourceTopicId/section/relatedReading and must carry the derived taxonomy fields.
const AUTHORED_QUESTION_KEYS = new Set([
  'id',
  'title',
  'prompt',
  'tags',
  'difficulty',
  'difficultyLabel',
  'minutes',
  'minutesLabel',
  'hints',
  'answer',
  'deeper',
  'followUps',
  'redFlags',
  'source',
  'domain',
  'format',
  'level',
  'roles',
  'familyId',
  'variantOf',
]);
const BANK_QUESTION_KEYS = new Set([
  ...AUTHORED_QUESTION_KEYS,
  'sourceTopicId',
  'section',
  'relatedReading',
]);

/** Remove // and block comments that sit outside string literals. */
function stripComments(text) {
  let out = '';
  let quote = null;
  let escaped = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    const next = text[i + 1];
    if (quote) {
      out += ch;
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
      out += ch;
      continue;
    }
    if (ch === '/' && next === '/') {
      while (i < text.length && text[i] !== '\n') i += 1;
      out += '\n';
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i += 1;
      i += 1;
      continue;
    }
    out += ch;
  }
  return out;
}

/**
 * Return source with comment and string-literal contents removed so static code
 * guards only inspect real code. Text inside a topic title or any other string
 * (e.g. `"the path: a field guide"` or `"TOPIC_META.push"`) cannot trigger them.
 */
function codeOnly(source) {
  let out = '';
  let quote = null;
  let escaped = false;
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    const next = source[i + 1];
    if (quote) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === quote) {
        quote = null;
        out += ch;
      }
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
      out += ch;
      continue;
    }
    if (ch === '/' && next === '/') {
      while (i < source.length && source[i] !== '\n') i += 1;
      out += '\n';
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) i += 1;
      i += 1;
      continue;
    }
    out += ch;
  }
  return out;
}

/**
 * Return the source text of the array/object literal assigned to `const <name>`,
 * scanning balanced brackets while ignoring comments and string contents.
 */
function readConstLiteral(source, name) {
  const matcher = new RegExp(`(?:export\\s+)?const\\s+${name}\\b[^=]*=\\s*`);
  const startMatch = matcher.exec(source);
  if (!startMatch) return null;
  const start = startMatch.index + startMatch[0].length;
  const open = source[start];
  if (open !== '[' && open !== '{') return null;
  const close = open === '[' ? ']' : '}';
  let depth = 0;
  let quote = null;
  let escaped = false;
  for (let i = start; i < source.length; i += 1) {
    const ch = source[i];
    const next = source[i + 1];
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '/' && next === '/') {
      while (i < source.length && source[i] !== '\n') i += 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) i += 1;
      i += 1;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
      continue;
    }
    if (ch === open) depth += 1;
    else if (ch === close) {
      depth -= 1;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  return null;
}

/** Read every string literal in a literal body (array contents or a section list). */
function readStringArray(literal) {
  if (!literal) return null;
  const cleaned = stripComments(literal);
  const values = [];
  const matcher = /'([^']*)'|"([^"]*)"|`([^`]*)`/g;
  for (const match of cleaned.matchAll(matcher)) {
    values.push(match[1] ?? match[2] ?? match[3]);
  }
  return values;
}

/**
 * Parse the flat `key: 'value'` fields of a TOPIC_META object literal body,
 * skipping string contents so commas/colons inside titles cannot confuse it.
 */
function parseObjectFields(body) {
  const fields = {};
  const text = stripComments(body);
  let i = 0;
  while (i < text.length) {
    // Move to the next identifier-like key.
    while (i < text.length && !/[A-Za-z_$]/.test(text[i])) i += 1;
    const keyStart = i;
    while (i < text.length && /[\w$]/.test(text[i])) i += 1;
    const key = text.slice(keyStart, i);
    while (i < text.length && /\s/.test(text[i])) i += 1;
    if (!key || text[i] !== ':') continue;
    i += 1;
    while (i < text.length && /\s/.test(text[i])) i += 1;
    const quote = text[i];
    if (quote === "'" || quote === '"' || quote === '`') {
      i += 1;
      let value = '';
      while (i < text.length && text[i] !== quote) {
        if (text[i] === '\\' && i + 1 < text.length) {
          const esc = text[i + 1];
          value += esc === 'n' ? '\n' : esc === 't' ? '\t' : esc;
          i += 2;
          continue;
        }
        value += text[i];
        i += 1;
      }
      i += 1; // closing quote
      fields[key] = value;
    } else {
      // Non-string value: record the key (so the allow-list and `path` checks still
      // see it) and skip to the next top-level comma.
      fields[key] = null;
      let depth = 0;
      while (i < text.length) {
        const ch = text[i];
        if (ch === "'" || ch === '"' || ch === '`') {
          const inner = ch;
          i += 1;
          while (i < text.length && text[i] !== inner) {
            if (text[i] === '\\') i += 1;
            i += 1;
          }
          i += 1;
          continue;
        }
        if (ch === '[' || ch === '{') depth += 1;
        else if (ch === ']' || ch === '}') depth -= 1;
        else if (ch === ',' && depth === 0) break;
        i += 1;
      }
    }
  }
  return fields;
}

const topicLiteral = readConstLiteral(topicsSource, 'TOPIC_META');
const parsedTopics = [];
if (!topicLiteral) {
  fail('src/data/topics.ts: could not read the TOPIC_META array');
} else {
  const meta = stripComments(topicLiteral);
  for (const entry of meta.matchAll(/\{([^{}]*)\}/g)) {
    const body = entry[1];
    const fields = parseObjectFields(body);
    parsedTopics.push({
      id: fields.id,
      title: fields.title,
      category: fields.category,
      section: fields.section,
      badge: fields.badge,
      path: fields.path,
      description: fields.description,
      keys: Object.keys(fields),
    });
  }
}

const topicById = new Map();
const allowedCategories = new Set(EXPECTED_CATEGORIES);

const categoryOrder = readStringArray(readConstLiteral(topicsSource, 'CATEGORY_ORDER'));
if (!categoryOrder || categoryOrder.length === 0) {
  fail('src/data/topics.ts: could not read CATEGORY_ORDER');
} else if (categoryOrder.join(',') !== EXPECTED_CATEGORIES.join(',')) {
  fail(
    `src/data/topics.ts: CATEGORY_ORDER must be [${EXPECTED_CATEGORIES.join(', ')}] (got [${categoryOrder.join(', ')}])`
  );
}

const sectionOrder = {};
const sectionOrderLiteral = readConstLiteral(topicsSource, 'CATEGORY_SECTION_ORDER');
if (!sectionOrderLiteral) {
  fail('src/data/topics.ts: could not read CATEGORY_SECTION_ORDER');
} else {
  const cleaned = stripComments(sectionOrderLiteral);
  for (const match of cleaned.matchAll(/([A-Za-z_$][\w$]*)\s*:\s*\[([^\]]*)\]/g)) {
    sectionOrder[match[1]] = readStringArray(match[2]) ?? [];
  }
}
const expectedSectionKeys = Object.keys(EXPECTED_SECTION_ORDER);
const actualSectionKeys = Object.keys(sectionOrder);
if (actualSectionKeys.sort().join(',') !== [...expectedSectionKeys].sort().join(',')) {
  fail(
    `src/data/topics.ts: CATEGORY_SECTION_ORDER must configure exactly [${expectedSectionKeys.join(', ')}] (got [${actualSectionKeys.join(', ')}])`
  );
}
for (const [category, expected] of Object.entries(EXPECTED_SECTION_ORDER)) {
  const actual = sectionOrder[category];
  if (!actual || actual.join('|') !== expected.join('|')) {
    fail(
      `src/data/topics.ts: CATEGORY_SECTION_ORDER.${category} must be [${expected.join(', ')}] (got ${
        actual ? `[${actual.join(', ')}]` : 'none'
      })`
    );
  }
}

// Every topic's `path` is a real archive note under one of the three note roots:
// 122 content notes, graphs/graph-notes.md, and the two scripts/sources bank notes.
const ARCHIVE_ROOTS = ['content/', 'graphs/', 'scripts/sources/'];
const EXPECTED_BANK_PATHS = Object.values(EXPECTED_BANK_TOPIC_PATHS);

for (const [index, topic] of parsedTopics.entries()) {
  const label = topic.id ? `topic "${topic.id}"` : `TOPIC_META entry ${index + 1}`;
  for (const key of topic.keys) {
    if (!TOPIC_KEYS.has(key)) {
      fail(`${label}: unexpected key "${key}" in TOPIC_META (allowed: ${[...TOPIC_KEYS].join(', ')})`);
    }
  }
  if (!topic.id) {
    fail(`${label}: missing id`);
    continue;
  }
  if (topicById.has(topic.id)) {
    fail(`duplicate topic id "${topic.id}" in src/data/topics.ts`);
    continue;
  }
  topicById.set(topic.id, topic);

  if (!topic.title) fail(`${label}: missing title`);
  if (typeof topic.description === 'string' && topic.description.trim() === '') {
    fail(`${label}: description must be a non-empty string when present`);
  }
  if (!topic.category || !allowedCategories.has(topic.category)) {
    fail(
      `${label}: category must be one of ${EXPECTED_CATEGORIES.join(', ')} (got "${topic.category ?? ''}")`
    );
  }
  if (topic.category === 'HLD' || topic.category === 'AI') {
    const order = sectionOrder[topic.category];
    if (!order) {
      fail(`${label}: CATEGORY_SECTION_ORDER has no section list for ${topic.category}`);
    } else if (!topic.section || !order.includes(topic.section)) {
      const allowed = order.map((name) => `"${name}"`).join(', ');
      fail(
        `${label}: ${topic.category} topics need a section in CATEGORY_SECTION_ORDER (${allowed}); got ${
          topic.section ? `"${topic.section}"` : 'none'
        }`
      );
    }
  } else if (topic.section !== undefined) {
    fail(
      `${label}: section is only allowed on HLD and AI topics (found section "${topic.section}" on category "${
        topic.category ?? ''
      }")`
    );
  }

  // The full-notes archive path: a non-empty markdown path under one of the
  // archived note roots, and the file must actually exist on disk.
  if (typeof topic.path !== 'string' || topic.path.trim() === '') {
    fail(`${label}: path is required and must be a non-empty string (the archive markdown note)`);
  } else {
    const notePath = topic.path;
    const expectedBankPath = EXPECTED_BANK_TOPIC_PATHS[topic.id];
    const noteRoot = ARCHIVE_ROOTS.find((prefix) => notePath.startsWith(prefix));
    if (!notePath.endsWith('.md') || !noteRoot || notePath.includes('..')) {
      fail(
        `${label}: path must be a markdown note under content/, graphs/ or scripts/sources/ (got "${notePath}")`
      );
    } else if (!existsSync(join(root, notePath))) {
      fail(`${label}: archive markdown note not found at "${notePath}"`);
    }
    if (expectedBankPath && notePath !== expectedBankPath) {
      fail(`${label}: bank-backed topic path must be "${expectedBankPath}" (got "${notePath}")`);
    }
    if (notePath.startsWith('graphs/') && notePath !== EXPECTED_ARCHIVE_GRAPH_PATH) {
      fail(`${label}: graph notes must resolve to "${EXPECTED_ARCHIVE_GRAPH_PATH}" (got "${notePath}")`);
    }
    if (notePath.startsWith('scripts/sources/') && !EXPECTED_BANK_PATHS.includes(notePath)) {
      fail(
        `${label}: scripts/sources notes may only be the two bank source notes (${EXPECTED_BANK_PATHS.join(', ')}); got "${notePath}"`
      );
    }
  }
}

// ---------------------------------------------------------------------------
// Full-notes archive inventory. Every catalog path was checked above, and every
// archived markdown note must be mapped by exactly one catalog topic — an
// unmapped note is content the shelf would miss. This also pins the archive
// roots: 122 content notes + graphs/graph-notes.md + 2 scripts/sources notes.
// ---------------------------------------------------------------------------
function listMarkdownNotes(dir, prefix) {
  const notes = [];
  if (!existsSync(dir)) return notes;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const relative = `${prefix}${entry.name}`;
    if (entry.isDirectory()) {
      notes.push(...listMarkdownNotes(join(dir, entry.name), `${relative}/`));
    } else if (entry.isFile() && entry.name.endsWith('.md')) {
      notes.push(relative);
    }
  }
  return notes;
}

const archiveInventory = [
  { prefix: 'content/', dir: join(root, 'content'), expected: EXPECTED_ARCHIVE_CONTENT_NOTES },
  { prefix: 'graphs/', dir: join(root, 'graphs'), expected: EXPECTED_ARCHIVE_GRAPH_NOTES },
  { prefix: 'scripts/sources/', dir: join(root, 'scripts/sources'), expected: EXPECTED_ARCHIVE_BANK_NOTES },
];
const discoveredArchiveNotes = [];
const archiveNoteCounts = { content: 0, graphs: 0, 'scripts/sources': 0 };
for (const { prefix, dir, expected } of archiveInventory) {
  const notes = listMarkdownNotes(dir, prefix);
  const key = prefix.replace(/\/$/, '');
  archiveNoteCounts[key] = notes.length;
  if (notes.length !== expected) {
    fail(`full-notes archive: expected ${expected} markdown note(s) under ${prefix}, found ${notes.length}`);
  }
  discoveredArchiveNotes.push(...notes);
}

const catalogArchivePaths = [...topicById.values()]
  .filter((topic) => typeof topic.path === 'string' && topic.path !== '')
  .map((topic) => topic.path);
const catalogArchivePathSet = new Set(catalogArchivePaths);
const catalogContentPaths = catalogArchivePaths.filter((p) => p.startsWith('content/'));
const catalogGraphPaths = catalogArchivePaths.filter((p) => p.startsWith('graphs/'));
const catalogBankPaths = catalogArchivePaths.filter((p) => p.startsWith('scripts/sources/'));

if (catalogArchivePathSet.size !== EXPECTED_REFERENCE_TOPICS) {
  fail(
    `reference catalog: expected ${EXPECTED_REFERENCE_TOPICS} distinct archive note paths (one per topic), found ${catalogArchivePathSet.size} across ${catalogArchivePaths.length} topic path(s)`
  );
}
if (catalogContentPaths.length !== EXPECTED_ARCHIVE_CONTENT_NOTES) {
  fail(
    `full-notes archive: expected ${EXPECTED_ARCHIVE_CONTENT_NOTES} catalog topics under content/, found ${catalogContentPaths.length}`
  );
}
if (catalogGraphPaths.length !== EXPECTED_ARCHIVE_GRAPH_NOTES) {
  fail(
    `full-notes archive: expected ${EXPECTED_ARCHIVE_GRAPH_NOTES} graph note topic (${EXPECTED_ARCHIVE_GRAPH_PATH}), found ${catalogGraphPaths.length}`
  );
}
if (catalogBankPaths.length !== EXPECTED_ARCHIVE_BANK_NOTES) {
  fail(
    `full-notes archive: expected ${EXPECTED_ARCHIVE_BANK_NOTES} bank source note topics under scripts/sources/, found ${catalogBankPaths.length}`
  );
}
for (const expectedBankPath of EXPECTED_BANK_PATHS) {
  if (!catalogBankPaths.includes(expectedBankPath)) {
    fail(`reference catalog: bank source note "${expectedBankPath}" is not mapped by any topic path`);
  }
}
for (const note of discoveredArchiveNotes) {
  if (!catalogArchivePathSet.has(note)) {
    fail(`full-notes archive: orphan note "${note}" is not mapped by any catalog topic path`);
  }
}

// Static checks run on code with comments and string contents masked so a topic
// title containing "path:" or "TOPIC_META.push" can never trigger a false positive.
const topicsCode = codeOnly(topicsSource);

// The catalogue consumers (Library, Search) rely on the category/section maps being
// exported; the validator reads the same literals.
for (const name of ['CATEGORY_ORDER', 'CATEGORY_SECTION_ORDER']) {
  if (!new RegExp(`\\bexport\\s+const\\s+${name}\\b`).test(topicsCode)) {
    fail(`src/data/topics.ts: ${name} must be exported (used by Library/Search and the validator)`);
  }
}

// The exported catalog must be the exact validated TOPIC_META array — no trimming,
// filtering or slicing that could make TOPICS diverge from the metadata checked above.
const topicsExportPattern = /\bexport\s+const\s+TOPICS\s*:\s*Topic\[\]\s*=\s*TOPIC_META\s*;/g;
const topicsExportMatches = [...topicsSource.matchAll(topicsExportPattern)];
if (topicsExportMatches.length !== 1) {
  fail(
    'src/data/topics.ts: expected exactly one `export const TOPICS: Topic[] = TOPIC_META;` (TOPICS must not be trimmed, filtered, sliced or otherwise re-derived from TOPIC_META)'
  );
}

// Obvious writes to the catalog arrays are rejected: array mutators, property or
// element assignments (including `TOPIC_META.length = 0`), increments, reflective
// writes (Object.assign/defineProperty, Reflect.set/deleteProperty) and `delete`.
// This is a best-effort static guard; the exact-export check above pins TOPICS to
// the validated TOPIC_META and TypeScript rejects reassignment of the consts.
const catalogWritePatterns = [
  {
    pattern: /\b(?:TOPIC_META|TOPICS)\s*\.\s*(?:push|pop|shift|unshift|splice|sort|reverse|fill|copyWithin)\s*\(/,
    label: 'mutating array method call',
  },
  {
    pattern: /\bObject\s*\.\s*assign\s*\(\s*(?:TOPIC_META|TOPICS)\b/,
    label: 'Object.assign write',
  },
  {
    pattern: /\bObject\s*\.\s*definePropert(?:y|ies)\s*\(\s*(?:TOPIC_META|TOPICS)\b/,
    label: 'Object.defineProperty write',
  },
  {
    pattern: /\bReflect\s*\.\s*(?:set|deleteProperty|defineProperty)\s*\(\s*(?:TOPIC_META|TOPICS)\b/,
    label: 'Reflect write',
  },
  {
    pattern: /\bdelete\s+(?:TOPIC_META|TOPICS)\b/,
    label: 'delete on catalog',
  },
  {
    pattern:
      /\b(?:TOPIC_META|TOPICS)\s*(?:(?:\.\s*[A-Za-z_$][\w$]*)|(?:\[[^\]]*\]))+\s*(?:\*\*|<<|>>>?|&&|\|\||[+\-*\/%&|^])?=(?!=)/,
    label: 'property/element assignment',
  },
  {
    pattern: /\b(?:TOPIC_META|TOPICS)\s*(?:(?:\.\s*[A-Za-z_$][\w$]*)|(?:\[[^\]]*\]))+\s*(?:\+\+|--)/,
    label: 'increment/decrement write',
  },
  {
    pattern: /\b(?:\+\+|--)\s*(?:TOPIC_META|TOPICS)\b/,
    label: 'increment/decrement write',
  },
];
for (const { pattern, label } of catalogWritePatterns) {
  if (pattern.test(topicsCode)) {
    fail(
      `src/data/topics.ts: TOPIC_META/TOPICS must not be mutated after declaration (${label}) — exported TOPICS must equal the validated TOPIC_META`
    );
  }
}

// Lesson and bank backing per topic id, filled in while validating content.
const lessonTopicCounts = new Map();
const bankTopicCounts = new Map();

const tracksDoc = readJson(join(contentDir, 'tracks.json'));
if (!tracksDoc?.tracks) {
  fail('src/content/tracks.json: missing { tracks: [] }');
  process.exit(1);
}

const allLessonIds = new Set();
const tracks = new Map();

for (const track of tracksDoc.tracks) {
  for (const key of ['id', 'order', 'title', 'shortTitle', 'tagline', 'description', 'outcome', 'tone', 'icon']) {
    if (track[key] === undefined || track[key] === '') fail(`track ${track.id ?? '?'}: missing ${key}`);
  }
  if (tracks.has(track.id)) fail(`duplicate track id: ${track.id}`);
  tracks.set(track.id, track);
  if (!Array.isArray(track.modules) || track.modules.length === 0) {
    fail(`track ${track.id}: modules must be a non-empty array`);
    continue;
  }
  for (const mod of track.modules) {
    if (!mod.id || !mod.title || !mod.summary) fail(`track ${track.id}: module is missing id/title/summary`);
    if (!Array.isArray(mod.lessons) || mod.lessons.length === 0) fail(`track ${track.id}/${mod.id}: no lessons`);
    for (const lid of mod.lessons ?? []) {
      if (allLessonIds.has(lid)) fail(`duplicate lesson id in tracks.json: ${lid}`);
      allLessonIds.add(lid);
    }
  }
}

const validCallouts = new Set(['signal', 'trap', 'tip']);
const validVisuals = new Set(['chain', 'steps', 'compare', 'formula', 'code']);
const validDifficulty = new Set(['Core', 'Senior', 'Staff']);

// RP-02 question taxonomy (shared L1-L4 rubric, domains, formats, roles). Keep
// these in step with scripts/extract-questions.mjs and src/studio/types.ts.
const validQuestionDomains = new Set([
  'ml-data-stats',
  'dl-llm-foundations',
  'prompting-tools',
  'retrieval-rag',
  'agents-harness',
  'evaluation-experiments',
  'production-security-cost',
  'ml-ai-system-design',
  'inference',
  'behavioral-leadership',
]);
const validQuestionFormats = new Set([
  'explain',
  'derive',
  'code',
  'trace-debug',
  'incident',
  'design',
  'hands-on-lab',
  'project-deep-dive',
  'behavioral',
]);
const validRubricLevels = new Set(['L1', 'L2', 'L3', 'L4']);
const validQuestionRoles = new Set([
  'ml-engineer',
  'ai-engineer',
  'applied-scientist',
  'fullstack-ai',
  'inference-platform',
  'leadership',
  'research',
]);
const SENIOR_L3_FORMATS = new Set(['design', 'incident', 'project-deep-dive', 'hands-on-lab', 'behavioral']);
const SENIOR_STAFF_L4_FORMATS = new Set(['design', 'behavioral', 'project-deep-dive', 'hands-on-lab']);
const LEVEL_LABEL_RE = /^(?:Core|Senior|Staff)(?:\/(?:Core|Senior|Staff))?$/;
const KEBAB_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * Shared L1-L4 rubric mapping, mirroring deriveLevel in scripts/extract-questions.mjs:
 * Core -> L1 (identical meaning in both banks), Core/Senior -> L2, Senior -> L2
 * (explain/derive/code/trace-debug) or L3 (design/incident/behavioral/project/lab),
 * Senior/Staff -> L3 or L4 (design/behavioral/project/lab), Staff -> L4.
 */
function deriveRubricLevel(levelLabel, format) {
  if (levelLabel === 'Core') return 'L1';
  if (levelLabel === 'Core/Senior') return 'L2';
  if (levelLabel === 'Senior') return SENIOR_L3_FORMATS.has(format) ? 'L3' : 'L2';
  if (levelLabel === 'Senior/Staff') return SENIOR_STAFF_L4_FORMATS.has(format) ? 'L4' : 'L3';
  if (levelLabel === 'Staff') return 'L4';
  return null;
}

/**
 * Shape checks for RP-02 metadata. Bank questions must carry domain/format/
 * level/roles (the extractor always emits them); authored questions may omit
 * all of them, keeping existing lesson tracks valid. Whenever a level is present
 * it must match the shared rubric derivation from its source label and format.
 */
function checkQuestionTaxonomy(q, where) {
  const id = q?.id ?? '?';
  for (const key of ['domain', 'format', 'level', 'roles', 'familyId', 'variantOf']) {
    if (q[key] === undefined) continue;
    if (key === 'roles') {
      if (!Array.isArray(q.roles) || q.roles.length === 0) fail(`${where} (${id}): roles must be a non-empty array when present`);
      else {
        for (const role of q.roles) {
          if (typeof role !== 'string' || !validQuestionRoles.has(role)) fail(`${where} (${id}): unknown role "${role}"`);
        }
        if (new Set(q.roles).size !== q.roles.length) fail(`${where} (${id}): roles must not repeat`);
      }
    } else if (typeof q[key] !== 'string' || q[key].trim() === '') {
      fail(`${where} (${id}): ${key} must be a non-empty string when present`);
    }
  }
  if (q.domain !== undefined && !validQuestionDomains.has(q.domain)) {
    fail(`${where} (${id}): unknown domain "${q.domain}"`);
  }
  if (q.format !== undefined && !validQuestionFormats.has(q.format)) {
    fail(`${where} (${id}): unknown format "${q.format}"`);
  }
  if (q.level !== undefined && !validRubricLevels.has(q.level)) {
    fail(`${where} (${id}): level must be L1 | L2 | L3 | L4`);
  }
  if (q.familyId !== undefined && !KEBAB_RE.test(q.familyId)) {
    fail(`${where} (${id}): familyId must be kebab-case`);
  }
  if (q.variantOf !== undefined) {
    if (!KEBAB_RE.test(q.variantOf)) fail(`${where} (${id}): variantOf must be a question id`);
    if (q.familyId === undefined) fail(`${where} (${id}): variantOf requires familyId`);
    if (q.variantOf === q.id) fail(`${where} (${id}): variantOf must not point at itself`);
  }
  if (q.level !== undefined) {
    const label = q.difficultyLabel ?? q.difficulty;
    if (typeof label !== 'string' || !LEVEL_LABEL_RE.test(label)) {
      fail(`${where} (${id}): level is present but the source level label "${label}" is not a recognized Core/Senior/Staff label`);
    } else {
      const expected = deriveRubricLevel(label, q.format ?? 'explain');
      if (expected !== q.level) {
        fail(
          `${where} (${id}): level ${q.level} does not match the shared rubric mapping for label "${label}" + format "${q.format ?? 'explain'}" (expected ${expected})`
        );
      }
    }
  }
}

/**
 * Reject markdown-file links (e.g. `[RAG](ai-rag.md)`) in structured content
 * fields rendered by ReferencePage. The full-notes archive is restored and its
 * own markdown may link `.md` notes (MarkdownViewer rewrites those links to
 * `/notes/:id`), but the structured reference renders lesson/question prose
 * directly, where a `.md` link would be dead. `relatedReading` is metadata that
 * ReferencePage intentionally does not render, so it is excluded here (it is
 * still type-checked).
 */
function checkMarkdownLinks(value, where, field) {
  const entries = Array.isArray(value) ? value : [value];
  for (const [i, entry] of entries.entries()) {
    if (typeof entry !== 'string' || !MARKDOWN_FILE_REF.test(entry)) continue;
    const suffix = Array.isArray(value) ? `${field}[${i}]` : field;
    const snippet = entry.length > 100 ? `${entry.slice(0, 100)}…` : entry;
    fail(
      `${where}: ${suffix} references a markdown file (.md) — structured reference prose must not link to markdown notes: "${snippet}"`
    );
  }
}

/** Fail on any key not in the object's exact allow-list (catches typo/unknown fields). */
function checkAllowedKeys(obj, allowed, where) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return;
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) {
      fail(`${where}: unexpected key "${key}" (allowed: ${[...allowed].join(', ')})`);
    }
  }
}

function checkQuestion(q, where, { authored }) {
  if (!q || typeof q !== 'object') return fail(`${where}: question must be an object`);
  checkAllowedKeys(q, authored ? AUTHORED_QUESTION_KEYS : BANK_QUESTION_KEYS, `${where} (${q.id ?? '?'})`);
  checkQuestionTaxonomy(q, where);
  if (!authored) {
    for (const key of ['domain', 'format', 'level', 'roles']) {
      if (q[key] === undefined) {
        fail(`${where} (${q.id ?? '?'}): extracted bank question is missing "${key}" — regenerate with npm run extract:questions`);
      }
    }
  }
  if (!q.id || typeof q.id !== 'string') fail(`${where}: question missing id`);
  if (!q.prompt || q.prompt.length < 15) fail(`${where} (${q.id}): prompt is missing or too short`);
  if (!q.answer || q.answer.length < 40) fail(`${where} (${q.id}): answer is missing or too short`);
  if (!Array.isArray(q.tags) || q.tags.length === 0) fail(`${where} (${q.id}): tags required`);
  if (authored) {
    if (!validDifficulty.has(q.difficulty)) fail(`${where} (${q.id}): difficulty must be Core | Senior | Staff`);
    if (typeof q.minutes !== 'number') fail(`${where} (${q.id}): minutes must be a number`);
    if (!q.source) fail(`${where} (${q.id}): source required`);
    if (q.answer && q.answer.trim().split(/\s+/).length < 55) {
      warn(`${where} (${q.id}): answer is under 55 words; aim for 90–170`);
    }
  }
  for (const key of ['hints', 'deeper', 'followUps', 'redFlags']) {
    if (q[key] !== undefined && (!Array.isArray(q[key]) || q[key].some((x) => typeof x !== 'string'))) {
      fail(`${where} (${q.id}): ${key} must be an array of strings`);
    }
  }
  for (const key of ['title', 'prompt', 'answer', 'deeper', 'followUps', 'redFlags', 'hints']) {
    checkMarkdownLinks(q[key], `${where} (${q.id})`, key);
  }
}

/**
 * Extra field checks for extracted bank questions: the fields ReferencePage
 * reads for headings, meta pills and answer sections. All are optional here, but
 * when present they must have the right shape.
 */
function checkBankQuestionFields(q, where) {
  for (const key of ['title', 'section', 'source', 'minutesLabel', 'difficultyLabel']) {
    if (q[key] !== undefined && (typeof q[key] !== 'string' || q[key].trim() === '')) {
      fail(`${where} (${q.id}): ${key} must be a non-empty string when present`);
    }
  }
  if (q.minutes !== undefined && (typeof q.minutes !== 'number' || !Number.isFinite(q.minutes))) {
    fail(`${where} (${q.id}): minutes must be a number when present`);
  }
  if (q.difficulty !== undefined && !validDifficulty.has(q.difficulty)) {
    fail(`${where} (${q.id}): difficulty must be Core | Senior | Staff when present`);
  }
  if (q.relatedReading !== undefined) {
    if (!Array.isArray(q.relatedReading) || q.relatedReading.some((entry) => typeof entry !== 'string')) {
      fail(`${where} (${q.id}): relatedReading must be an array of strings`);
    }
  }
  // `section` is rendered as the bank group heading and `source` as its fallback;
  // `relatedReading` is intentionally excluded (metadata, not rendered).
  checkMarkdownLinks(q.section, `${where} (${q.id})`, 'section');
  checkMarkdownLinks(q.source, `${where} (${q.id})`, 'source');
}

function checkVisual(v, where) {
  if (!v || typeof v !== 'object') return fail(`${where}: visual must be an object`);
  if (!validVisuals.has(v.kind)) return fail(`${where}: unknown visual kind "${v.kind}"`);
  checkAllowedKeys(v, VISUAL_KEYS[v.kind], where);
  if (!v.title) fail(`${where}: visual missing title`);
  if (v.kind === 'chain') {
    if (!Array.isArray(v.steps) || v.steps.length < 3 || v.steps.length > 5) fail(`${where}: chain needs 3–5 steps`);
    if (v.steps?.some((s) => typeof s !== 'string' || s.length > 42)) warn(`${where}: chain steps should be short strings (≤ 42 chars)`);
  }
  if (v.kind === 'steps') {
    if (!Array.isArray(v.items) || v.items.length < 3 || v.items.length > 4) fail(`${where}: steps visual needs 3–4 items`);
    for (const [i, item] of (Array.isArray(v.items) ? v.items : []).entries()) {
      checkAllowedKeys(item, STEP_ITEM_KEYS, `${where}: steps item ${i + 1}`);
      if (!item.label || !item.text) fail(`${where}: each step needs label + text`);
    }
  }
  if (v.kind === 'compare') {
    for (const side of ['left', 'right']) {
      checkAllowedKeys(v[side], COMPARE_SIDE_KEYS, `${where}: compare.${side}`);
      if (!v[side]?.label || !Array.isArray(v[side]?.items) || v[side].items.length < 2) {
        fail(`${where}: compare.${side} needs label + at least 2 items`);
      }
    }
  }
  if (v.kind === 'formula') {
    if (!v.expression || !v.caption) fail(`${where}: formula needs expression + caption`);
    if (v.legend !== undefined && !Array.isArray(v.legend)) fail(`${where}: formula legend must be an array`);
    if (Array.isArray(v.legend)) {
      for (const [i, item] of v.legend.entries()) {
        checkAllowedKeys(item, FORMULA_LEGEND_KEYS, `${where}: formula legend ${i + 1}`);
      }
    }
  }
  if (v.kind === 'code') {
    if (!v.code || !v.language) fail(`${where}: code visual needs language + code`);
    if (v.code && v.code.split('\n').length > 14) warn(`${where}: code visual is longer than 14 lines`);
  }
}

/**
 * Visual explainers are rendered too: check their prose fields (title, caption,
 * step/compare/formula text) for dead markdown links. `code` visuals are literal
 * code, so only their title/caption are treated as prose.
 */
function checkVisualMarkdown(v, where) {
  if (!v || typeof v !== 'object') return;
  checkMarkdownLinks(v.title, where, 'visual.title');
  checkMarkdownLinks(v.caption, where, 'visual.caption');
  if (v.kind === 'chain') {
    checkMarkdownLinks(v.steps, where, 'visual.steps');
  }
  if (v.kind === 'steps') {
    for (const [i, item] of (Array.isArray(v.items) ? v.items : []).entries()) {
      if (!item) continue;
      checkMarkdownLinks(item.label, where, `visual.items[${i}].label`);
      checkMarkdownLinks(item.text, where, `visual.items[${i}].text`);
    }
  }
  if (v.kind === 'compare') {
    for (const side of ['left', 'right']) {
      checkMarkdownLinks(v[side]?.label, where, `visual.${side}.label`);
      checkMarkdownLinks(v[side]?.items, where, `visual.${side}.items`);
    }
  }
  if (v.kind === 'formula') {
    checkMarkdownLinks(v.expression, where, 'visual.expression');
    for (const [i, item] of (Array.isArray(v.legend) ? v.legend : []).entries()) {
      if (!item) continue;
      checkMarkdownLinks(item.symbol, where, `visual.legend[${i}].symbol`);
      checkMarkdownLinks(item.meaning, where, `visual.legend[${i}].meaning`);
    }
  }
}

function checkLesson(lesson, track, expectedIds, fileLabel) {
  const where = `${fileLabel} :: ${lesson.id ?? '?'}`;
  checkAllowedKeys(lesson, LESSON_KEYS, where);
  if (!lesson.id) return fail(`${where}: missing id`);
  if (!expectedIds.has(lesson.id)) {
    fail(`${where}: lesson id is not mapped in tracks.json for track ${track.id}`);
    return;
  }
  expectedIds.delete(lesson.id);
  const topic = topicById.get(lesson.topicId);
  if (!topic) {
    fail(`${where}: unknown topicId "${lesson.topicId}"`);
  } else {
    lessonTopicCounts.set(topic.id, (lessonTopicCounts.get(topic.id) ?? 0) + 1);
    // Lesson-backed topics must sit in the category of the track their lesson belongs to.
    if (topic.category !== track.shortTitle) {
      fail(
        `${where}: topic "${topic.id}" has category "${topic.category}" but track "${track.id}" shortTitle is "${track.shortTitle}"`
      );
    }
  }
  for (const key of ['title', 'promise', 'mentalModel']) {
    if (!lesson[key] || lesson[key].length < 8) fail(`${where}: ${key} is missing or too short`);
  }
  checkMarkdownLinks(lesson.title, where, 'title');
  checkMarkdownLinks(lesson.kicker, where, 'kicker');
  checkMarkdownLinks(lesson.promise, where, 'promise');
  checkMarkdownLinks(lesson.mentalModel, where, 'mentalModel');
  if (typeof lesson.minutes !== 'number') fail(`${where}: minutes must be a number`);
  if (!validDifficulty.has(lesson.level)) fail(`${where}: level must be Core | Senior | Staff`);

  if (!Array.isArray(lesson.sections) || lesson.sections.length < 3 || lesson.sections.length > 5) {
    fail(`${where}: sections must contain 3–5 entries`);
  }
  let visualCount = 0;
  let calloutCount = 0;
  for (const [i, s] of (lesson.sections ?? []).entries()) {
    const sw = `${where} section ${i + 1}`;
    checkAllowedKeys(s, SECTION_KEYS, sw);
    if (!s.title) fail(`${sw}: missing title`);
    checkMarkdownLinks(s.title, sw, 'title');
    checkMarkdownLinks(s.kicker, sw, 'kicker');
    checkMarkdownLinks(s.body, sw, 'body');
    checkMarkdownLinks(s.bullets, sw, 'bullets');
    if (!Array.isArray(s.body) || s.body.length < 2) fail(`${sw}: body must have at least 2 paragraphs`);
    if (s.body?.some((p) => typeof p !== 'string' || p.length < 20)) fail(`${sw}: body paragraphs must be strings (≥ 20 chars)`);
    if (s.bullets !== undefined && (!Array.isArray(s.bullets) || s.bullets.length < 2)) fail(`${sw}: bullets must be an array of ≥ 2 strings`);
    if (s.callout) {
      calloutCount++;
      checkAllowedKeys(s.callout, CALLOUT_KEYS, `${sw}: callout`);
      if (!validCallouts.has(s.callout.kind) || !s.callout.title || !s.callout.text) fail(`${sw}: callout needs kind (signal|trap|tip), title, text`);
      checkMarkdownLinks(s.callout.title, sw, 'callout.title');
      checkMarkdownLinks(s.callout.text, sw, 'callout.text');
    }
    if (s.visual) {
      visualCount++;
      checkVisual(s.visual, sw);
      checkVisualMarkdown(s.visual, sw);
    }
  }
  if (visualCount < 1) fail(`${where}: needs at least 1 visual explainer`);
  if (calloutCount < 1) fail(`${where}: needs at least 1 callout`);
  if (visualCount < 2) warn(`${where}: only ${visualCount} visual explainer(s); aim for 2`);

  if (!lesson.lens) fail(`${where}: missing lens`);
  else {
    checkAllowedKeys(lesson.lens, LENS_KEYS, `${where}: lens`);
    for (const key of ['questionId', 'why', 'trap']) {
      if (!lesson.lens[key] || typeof lesson.lens[key] !== 'string') fail(`${where}: lens.${key} missing`);
    }
    for (const key of ['listenFor', 'skeleton']) {
      if (!Array.isArray(lesson.lens[key]) || lesson.lens[key].length < 2) fail(`${where}: lens.${key} needs at least 2 strings`);
    }
    checkMarkdownLinks(lesson.lens.why, where, 'lens.why');
    checkMarkdownLinks(lesson.lens.trap, where, 'lens.trap');
    checkMarkdownLinks(lesson.lens.listenFor, where, 'lens.listenFor');
    checkMarkdownLinks(lesson.lens.skeleton, where, 'lens.skeleton');
  }

  if (!Array.isArray(lesson.questions) || lesson.questions.length !== 2) {
    fail(`${where}: exactly 2 questions required`);
  }
  for (const [i, q] of (lesson.questions ?? []).entries()) {
    checkQuestion(q, `${where} question ${i + 1}`, { authored: true });
  }
  if (lesson.questions?.[0] && lesson.lens?.questionId !== lesson.questions[0].id) {
    fail(`${where}: lens.questionId must equal questions[0].id ("${lesson.questions?.[0]?.id}")`);
  }

  if (!Array.isArray(lesson.check) || lesson.check.length !== 2) fail(`${where}: exactly 2 checks required`);
  for (const [i, c] of (lesson.check ?? []).entries()) {
    const cw = `${where} check ${i + 1}`;
    checkAllowedKeys(c, CHECK_KEYS, cw);
    if (!c.prompt) fail(`${cw}: missing prompt`);
    if (!Array.isArray(c.options) || c.options.length < 3 || c.options.length > 5) fail(`${cw}: options must have 3–5 entries`);
    if (new Set(c.options).size !== c.options?.length) fail(`${cw}: duplicate options`);
    if (!Number.isInteger(c.answer) || c.answer < 0 || c.answer >= (c.options?.length ?? 0)) fail(`${cw}: answer index out of range`);
    if (!c.explanation) fail(`${cw}: missing explanation`);
    checkMarkdownLinks(c.prompt, cw, 'prompt');
    checkMarkdownLinks(c.options, cw, 'options');
    checkMarkdownLinks(c.explanation, cw, 'explanation');
  }

  if (!Array.isArray(lesson.cards) || lesson.cards.length < 3 || lesson.cards.length > 6) {
    fail(`${where}: cards must contain 3–6 entries`);
  }
  for (const [i, c] of (lesson.cards ?? []).entries()) {
    checkAllowedKeys(c, CARD_KEYS, `${where} card ${i + 1}`);
    if (!c.front || !c.back) fail(`${where} card ${i + 1}: front and back required`);
    checkMarkdownLinks(c.front, `${where} card ${i + 1}`, 'front');
    checkMarkdownLinks(c.back, `${where} card ${i + 1}`, 'back');
  }
}

let lessonCount = 0;
const seenQuestionIds = new Map();
const taxonomyRecords = [];
let authoredQuestionCount = 0;

for (const [trackId, track] of tracks) {
  const path = join(contentDir, 'tracks', `${trackId}.json`);
  if (!existsSync(path)) {
    fail(`missing track file src/content/tracks/${trackId}.json`);
    continue;
  }
  const doc = readJson(path);
  if (!doc?.lessons) {
    fail(`src/content/tracks/${trackId}.json: missing { lessons: [] }`);
    continue;
  }
  const expectedIds = new Set(track.modules.flatMap((m) => m.lessons));
  for (const lesson of doc.lessons) {
    checkLesson(lesson, track, expectedIds, `tracks/${trackId}.json`);
    lessonCount++;
    for (const q of lesson.questions ?? []) {
      authoredQuestionCount++;
      if (seenQuestionIds.has(q.id)) fail(`duplicate question id "${q.id}" (${seenQuestionIds.get(q.id)} and ${trackId})`);
      seenQuestionIds.set(q.id, trackId);
      taxonomyRecords.push({ q, where: `tracks/${trackId}.json (${q.id})` });
    }
  }
  for (const missing of expectedIds) fail(`tracks/${trackId}.json: lesson "${missing}" is mapped in tracks.json but missing from the file`);
}

// Extracted question bank (built by scripts/extract-questions.mjs). Every bank
// question must name the reference topic it belongs to; a missing sourceTopicId
// would silently orphan it from the reference library.
let bankCount = 0;
const bankPath = join(contentDir, 'questions.generated.json');
if (existsSync(bankPath)) {
  const bank = readJson(bankPath);
  if (!bank?.questions) fail('questions.generated.json: missing { questions: [] }');
  for (const [i, q] of (bank?.questions ?? []).entries()) {
    const where = `questions.generated.json [${i}]`;
    checkQuestion(q, where, { authored: false });
    checkBankQuestionFields(q, where);
    if (seenQuestionIds.has(q.id)) fail(`duplicate question id "${q.id}" (${seenQuestionIds.get(q.id)} and extracted bank)`);
    seenQuestionIds.set(q.id, 'extracted');
    taxonomyRecords.push({ q, where: `questions.generated.json (${q.id})` });
    if (typeof q.sourceTopicId !== 'string' || q.sourceTopicId === '') {
      fail(`${where} (${q.id}): sourceTopicId is required and must name a reference topic`);
    } else if (!topicById.has(q.sourceTopicId)) {
      fail(`${where} (${q.id}): unknown sourceTopicId "${q.sourceTopicId}"`);
    } else {
      bankTopicCounts.set(q.sourceTopicId, (bankTopicCounts.get(q.sourceTopicId) ?? 0) + 1);
    }
    bankCount++;
  }
  if (bankCount === 0) fail('questions.generated.json has no questions — the catalog expects 90 bank questions');
} else {
  fail('questions.generated.json is missing — the reference catalog includes 2 bank-backed topics (run scripts/extract-questions.mjs)');
}

// RP-02 scenario families: every family has exactly one canonical question (no
// variantOf); every variant points at that canonical question in the same
// family. Questions without familyId are independent and need no variantOf.
const questionRecordsById = new Map(taxonomyRecords.map((record) => [record.q.id, record]));
const familyCanonicals = new Map();
for (const { q, where } of taxonomyRecords) {
  if (q.familyId === undefined) {
    if (q.variantOf !== undefined) fail(`${where}: variantOf requires familyId`);
    continue;
  }
  if (q.variantOf === undefined) {
    familyCanonicals.set(q.familyId, [...(familyCanonicals.get(q.familyId) ?? []), q.id]);
    continue;
  }
  const base = questionRecordsById.get(q.variantOf);
  if (!base) fail(`${where}: variantOf "${q.variantOf}" does not name a question`);
  else {
    if (base.q.familyId !== q.familyId) {
      fail(`${where}: family "${q.familyId}" does not match variantOf "${q.variantOf}" (family "${base.q.familyId ?? 'none'}")`);
    }
    if (base.q.variantOf !== undefined) {
      fail(`${where}: variantOf "${q.variantOf}" is itself a variant; point at the family's canonical question`);
    }
  }
}
const familyIds = new Set(taxonomyRecords.map(({ q }) => q.familyId).filter(Boolean));
for (const familyId of familyIds) {
  const canonicals = familyCanonicals.get(familyId) ?? [];
  if (canonicals.length !== 1) {
    fail(`question family "${familyId}": expected exactly one canonical question (no variantOf), found ${canonicals.length}: ${canonicals.join(', ') || 'none'}`);
  }
}

// Reference catalog invariants (hybrid shelf):
//  - every catalog topic has a readable archive markdown note (checked above);
//  - every catalog topic is EXACTLY ONE of lesson-backed, bank-backed or
//    archive-only: lesson-backed (>0 lessons; category matches track shortTitle,
//    checked while validating lessons), bank-backed (>0 AI bank questions; must be
//    AI; never mixed with lessons) or archive-only (no studio backing, 104 topics);
//  - studio-backed = lesson-backed ∪ bank-backed, and that split is pinned to the
//    exact 21 studio ids so a topic cannot silently move between layers.
const lessonBackedTopics = [];
const bankBackedTopics = [];
const archiveOnlyTopics = [];
const studioTopicSet = new Set();
const pinnedStudioIds = new Set(EXPECTED_STUDIO_TOPIC_IDS);
const expectedBankTopicIds = new Set(Object.keys(EXPECTED_BANK_QUESTION_COUNTS));

if (
  pinnedStudioIds.size !== EXPECTED_STUDIO_TOPIC_IDS.length ||
  pinnedStudioIds.size !== EXPECTED_STUDIO_TOPICS
) {
  fail(
    `reference catalog: EXPECTED_STUDIO_TOPIC_IDS must list ${EXPECTED_STUDIO_TOPICS} unique ids (found ${EXPECTED_STUDIO_TOPIC_IDS.length} entries / ${pinnedStudioIds.size} unique)`
  );
}

for (const topic of topicById.values()) {
  const lessonsForTopic = lessonTopicCounts.get(topic.id) ?? 0;
  const bankQuestionsForTopic = bankTopicCounts.get(topic.id) ?? 0;

  if (bankQuestionsForTopic > 0 && topic.category !== 'AI') {
    fail(`topic "${topic.id}": bank-backed topics must be AI (got "${topic.category}")`);
  }
  if (lessonsForTopic > 0 && bankQuestionsForTopic > 0) {
    fail(
      `topic "${topic.id}": appears in both the lesson-backed and bank-backed sets — every catalog topic must be exactly one of lesson-backed, bank-backed or archive-only`
    );
  }

  if (lessonsForTopic > 0) {
    lessonBackedTopics.push(topic);
    studioTopicSet.add(topic.id);
  } else if (bankQuestionsForTopic > 0) {
    bankBackedTopics.push(topic);
    studioTopicSet.add(topic.id);
  } else {
    archiveOnlyTopics.push(topic);
  }
}

// Every topic — studio-backed or archive-only — must be readable from its note.
const archiveNoteReadableTopics = [...topicById.values()].filter(
  (topic) =>
    typeof topic.path === 'string' &&
    topic.path.endsWith('.md') &&
    existsSync(join(root, topic.path))
);
if (archiveNoteReadableTopics.length !== EXPECTED_REFERENCE_TOPICS) {
  fail(
    `reference catalog: every topic must have a readable archive markdown note — expected ${EXPECTED_REFERENCE_TOPICS}, found ${archiveNoteReadableTopics.length}`
  );
}

// Studio/archive split must match the pinned id set in both directions.
for (const id of pinnedStudioIds) {
  if (!topicById.has(id)) {
    fail(`studio/archive split drift: pinned studio-backed topic "${id}" is missing from the catalog`);
  } else if (!studioTopicSet.has(id)) {
    fail(
      `studio/archive split drift: pinned studio-backed topic "${id}" has no lessons or bank questions (it would open as archive-only)`
    );
  }
}
for (const id of studioTopicSet) {
  if (!pinnedStudioIds.has(id)) {
    fail(
      `studio/archive split drift: topic "${id}" has studio backing (lessons or bank questions) but is not in the pinned studio-backed id set`
    );
  }
}
for (const topic of archiveOnlyTopics) {
  if (pinnedStudioIds.has(topic.id)) {
    fail(`studio/archive split drift: pinned studio-backed topic "${topic.id}" is classified as archive-only`);
  }
}

// Bank-backed topics are exactly the two AI bank ids with their expected counts.
for (const topicId of expectedBankTopicIds) {
  if (!bankBackedTopics.some((topic) => topic.id === topicId)) {
    fail(`bank-backed topics: expected "${topicId}" to be bank-backed (has no bank questions or also has lessons)`);
  }
}
for (const topic of bankBackedTopics) {
  if (!expectedBankTopicIds.has(topic.id)) {
    fail(`bank-backed topics: unexpected bank-backed topic "${topic.id}" (expected only ${[...expectedBankTopicIds].join(', ')})`);
  }
}

// Explicit count assertions guard against partial or hand-edited content: the
// catalog must stay at 125 topics (21 studio-backed: 19 lesson-backed + 2
// bank-backed; 104 archive-only/archive-backed), and the two AI bank topics must
// keep their 62 and 28 questions.
if (topicById.size !== EXPECTED_REFERENCE_TOPICS) {
  fail(`reference catalog: expected ${EXPECTED_REFERENCE_TOPICS} topics, found ${topicById.size}`);
}
if (studioTopicSet.size !== EXPECTED_STUDIO_TOPICS) {
  fail(`reference catalog: expected ${EXPECTED_STUDIO_TOPICS} studio-backed topics, found ${studioTopicSet.size}`);
}
if (lessonBackedTopics.length !== EXPECTED_LESSON_BACKED_TOPICS) {
  fail(`reference catalog: expected ${EXPECTED_LESSON_BACKED_TOPICS} lesson-backed topics, found ${lessonBackedTopics.length}`);
}
if (bankBackedTopics.length !== EXPECTED_BANK_BACKED_TOPICS) {
  fail(`reference catalog: expected ${EXPECTED_BANK_BACKED_TOPICS} bank-backed topics, found ${bankBackedTopics.length}`);
}
if (archiveOnlyTopics.length !== EXPECTED_ARCHIVE_BACKED_TOPICS) {
  fail(
    `reference catalog: expected ${EXPECTED_ARCHIVE_BACKED_TOPICS} archive-backed (archive-only) topics, found ${archiveOnlyTopics.length}`
  );
}
if (lessonBackedTopics.length + bankBackedTopics.length + archiveOnlyTopics.length !== topicById.size) {
  fail(
    `reference catalog: every catalog topic must appear in exactly one of lesson-backed, bank-backed or archive-only (${lessonBackedTopics.length} + ${bankBackedTopics.length} + ${archiveOnlyTopics.length} classified of ${topicById.size})`
  );
}
for (const [topicId, expected] of Object.entries(EXPECTED_BANK_QUESTION_COUNTS)) {
  const actual = bankTopicCounts.get(topicId) ?? 0;
  if (actual !== expected) {
    fail(`bank questions: expected ${expected} with sourceTopicId "${topicId}", found ${actual}`);
  }
}

// Unreferenced track files are a sign of a typo or incomplete wiring.
for (const file of readdirSync(join(contentDir, 'tracks'))) {
  if (file.endsWith('.json') && !tracks.has(file.replace(/\.json$/, ''))) {
    warn(`tracks/${file} has no matching track in tracks.json`);
  }
}

const totalCards = (() => {
  let n = 0;
  for (const [trackId] of tracks) {
    const p = join(contentDir, 'tracks', `${trackId}.json`);
    if (!existsSync(p)) continue;
    try {
      const doc = JSON.parse(readFileSync(p, 'utf8'));
      n += doc.lessons.reduce((sum, l) => sum + (l.cards?.length ?? 0), 0);
    } catch {}
  }
  return n;
})();

// Explicit content-count pins: partial or hand-edited tracks/bank must fail loudly
// instead of silently shrinking or inflating the reference library.
if (lessonCount !== EXPECTED_LESSONS || allLessonIds.size !== EXPECTED_LESSONS) {
  fail(
    `content counts: expected ${EXPECTED_LESSONS} lessons, found ${lessonCount} in track files and ${allLessonIds.size} mapped in tracks.json`
  );
}
if (authoredQuestionCount !== EXPECTED_AUTHORED_QUESTIONS) {
  fail(`content counts: expected ${EXPECTED_AUTHORED_QUESTIONS} authored questions, found ${authoredQuestionCount}`);
}
if (bankCount !== EXPECTED_BANK_QUESTIONS) {
  fail(`content counts: expected ${EXPECTED_BANK_QUESTIONS} bank questions, found ${bankCount}`);
}
if (seenQuestionIds.size !== EXPECTED_UNIQUE_QUESTION_IDS) {
  fail(
    `content counts: expected ${EXPECTED_UNIQUE_QUESTION_IDS} unique question ids across authored + bank, found ${seenQuestionIds.size}`
  );
}
if (totalCards !== EXPECTED_CARDS) {
  fail(`content counts: expected ${EXPECTED_CARDS} recall cards, found ${totalCards}`);
}

console.log(`Track validation: ${tracks.size} tracks, ${lessonCount}/${allLessonIds.size} lessons, ${authoredQuestionCount} authored questions, ${totalCards} cards`);
if (bankCount) console.log(`Extracted bank: ${bankCount} questions`);
console.log(
  `Full-notes archive: ${discoveredArchiveNotes.length} notes (${archiveNoteCounts.content} content + ${archiveNoteCounts.graphs} graph + ${archiveNoteCounts['scripts/sources']} bank sources)`
);
console.log(
  `Reference topics: ${topicById.size} (${studioTopicSet.size} studio-backed: ${lessonBackedTopics.length} lesson-backed + ${bankBackedTopics.length} bank-backed; ${archiveOnlyTopics.length} archive-backed)`
);
if (warnings.length) {
  console.log(`\n${warnings.length} warning(s):`);
  for (const w of warnings) console.log(`  ! ${w}`);
}
if (errors.length) {
  console.error(`\n${errors.length} error(s):`);
  for (const e of errors) console.error(`  ✗ ${e}`);
  process.exit(1);
}
console.log('\nContent is valid.');
