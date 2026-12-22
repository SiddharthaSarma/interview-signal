#!/usr/bin/env node
/**
 * Deterministically extract Signal's structured question bank from the curated
 * AI interview markdown notes. No external dependencies.
 *
 * Sources (curated raw notes kept under scripts/sources/):
 *   1. scripts/sources/ai-interview-questions.md            -> 45 Qs + 3 design prompts
 *   2. scripts/sources/ai-production-interview-questions.md -> 25 constrained scenarios
 *
 * The primary bank's "How to Use", "Abbreviations", "Questions to Ask the
 * Interviewer", "Red-Flag Answers", and "Final Checklist" sections are not
 * questions and are intentionally skipped. The production bank's two design
 * rounds, rubric, checklist, and reading list are also not in the per-question
 * shape and are skipped (they are reference/design material, not Q+A records).
 *
 * Usage: node scripts/extract-questions.mjs
 * Output: src/content/questions.generated.json -> { "questions": [Question, ...] }
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUTPUT = join(ROOT, 'src/content/questions.generated.json');

const SOURCES = [
  {
    key: 'primary',
    file: 'scripts/sources/ai-interview-questions.md',
    source: 'AI Interview Question Bank',
    sourceTopicId: 'ai-interview-questions',
    idPrefix: 'ai-bank',
    style: 'primary',
    expectedQuestions: 48, // Q1-Q45 plus Prompt 1-Prompt 3
  },
  {
    key: 'production',
    file: 'scripts/sources/ai-production-interview-questions.md',
    source: 'Production AI Interview Questions — Scenario Bank',
    sourceTopicId: 'ai-production-questions', // matching topic id in src/data/topics.ts
    idPrefix: 'ai-production',
    style: 'production',
    expectedQuestions: 25, // Q1-Q25
  },
];

const DIFFICULTIES = new Set(['Core', 'Senior', 'Staff']);

function fail(message) {
  throw new Error(message);
}

function assert(condition, message) {
  if (!condition) fail(message);
}

// ---------------------------------------------------------------------------
// Text helpers
// ---------------------------------------------------------------------------

/** Strip a single pair of wrapping straight double quotes. */
function unwrapQuoted(raw) {
  const text = raw.trim();
  if (text.length >= 2 && text.startsWith('"') && text.endsWith('"')) {
    return text.slice(1, -1).trim();
  }
  return text;
}

/** Turn markdown backslash escapes (e.g. \* or \_) into their literal characters. */
function unescapeMarkdown(text) {
  return text.replace(/\\([!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~])/g, '$1');
}

/** Text of a labeled field joined from its inline remainder and continuation lines. */
function fieldText(field) {
  return [field.inline, ...field.lines]
    .map((part) => part.trim())
    .filter(Boolean)
    .join('\n\n');
}

/** Normalize prose: unwrap outer quotes and remove markdown escapes. */
function cleanProse(raw) {
  return unescapeMarkdown(unwrapQuoted(raw)).trim();
}

/** Collapse a paragraph field to one line (used by inline fields such as tags). */
function oneLine(raw) {
  return raw.replace(/\s+/g, ' ').trim();
}

// ---------------------------------------------------------------------------
// Heading and field parsing
// ---------------------------------------------------------------------------

function parseQuestionHeading(heading, style) {
  const q = heading.match(/^Q(\d+)\.\s+(.+)$/);
  if (q) return { kind: 'q', number: Number(q[1]), rawTitle: q[2].trim() };
  if (style === 'primary') {
    const p = heading.match(/^Prompt (\d+):\s+(.+)$/);
    if (p) return { kind: 'prompt', number: Number(p[1]), rawTitle: p[2].trim() };
  }
  return null;
}

const LABEL_RE = /^\*\*([^*]+?):\*\*\s*(.*)$/;

/** Field labels have optional parentheticals such as "(about 60 seconds)". */
function normalizeLabel(label) {
  return label.replace(/\s*\([^()]*\)\s*$/, '').trim();
}

const LIST_SUPPORT_LABELS = new Set([
  'Clarify first',
  'Architecture and mechanics to draw',
  'Architecture and controls',
  'Components and design choices',
  'Evaluation and launch',
  'Evaluation',
  'Go deeper',
]);

const TEXT_SUPPORT_LABELS = new Set([
  'Tradeoffs and follow-ups',
  'Cross-cutting approach',
  'Evidence and launch bar',
]);

const TESTING_LABELS = new Set(['What they are testing', 'What you are testing']);

const ALLOWED_LABELS = new Set([
  'Tags',
  'Scenario',
  'Interviewer prompt',
  'Model answer',
  'Answer blueprint',
  'Strong answer',
  'Go deeper',
  'Follow-up twists',
  'Red flags',
  'Related reading',
  ...LIST_SUPPORT_LABELS,
  ...TEXT_SUPPORT_LABELS,
  ...TESTING_LABELS,
]);

/**
 * Split a question block into labeled fields. Throws on unrecognized bold
 * labels so new source material can never be silently dropped.
 */
function parseFields(block, ctx) {
  const fields = [];
  let current = null;
  block.lines.forEach((raw, offset) => {
    const match = raw.match(LABEL_RE);
    if (match) {
      const label = match[1].trim();
      const base = normalizeLabel(label);
      if (!ALLOWED_LABELS.has(base)) {
        fail(`${ctx}: unrecognized field label "**${label}:**" at line ${block.start + 1 + offset}`);
      }
      current = { label, base, inline: match[2], lines: [] };
      fields.push(current);
    } else if (current) {
      current.lines.push(raw);
    } else if (raw.trim()) {
      fail(`${ctx}: unexpected content before the first field label: ${JSON.stringify(raw.slice(0, 90))}`);
    }
  });
  if (fields.length === 0) fail(`${ctx}: no labeled fields found`);
  return fields;
}

function indexFields(fields, ctx) {
  const byBase = new Map();
  for (const field of fields) {
    if (byBase.has(field.base)) fail(`${ctx}: duplicate field "**${field.label}:**"`);
    byBase.set(field.base, field);
  }
  return byBase;
}

function requireField(byBase, base, ctx) {
  const field = byBase.get(base);
  if (!field) fail(`${ctx}: missing required field "**${base}:**"`);
  return field;
}

// ---------------------------------------------------------------------------
// Field converters
// ---------------------------------------------------------------------------

/**
 * Parse "**Tags:** Core/Senior · themes · 5–7 min".
 * Some banks order the parts as "level · minutes · themes", so classification
 * is by shape, not position.
 *
 * `difficulty` is normalized to the highest level named (Core/Senior -> Senior,
 * Senior/Staff -> Staff); the untouched source label is kept in
 * `difficultyLabel`. `minutes` uses the low end of the source range; the raw
 * range is kept in `minutesLabel`.
 */
function parseTags(raw, ctx) {
  const parts = oneLine(raw)
    .split(/\s*·\s*/)
    .map((part) => part.trim())
    .filter(Boolean);

  let levelLabel = null;
  let minutesLabel = null;
  const themes = [];

  for (const part of parts) {
    if (/^(?:Core|Senior|Staff)(?:\/(?:Core|Senior|Staff))?$/.test(part)) {
      if (levelLabel) fail(`${ctx}: multiple level parts in Tags: "${levelLabel}" and "${part}"`);
      levelLabel = part;
    } else if (/\bmin\b/.test(part)) {
      if (minutesLabel) fail(`${ctx}: multiple duration parts in Tags: "${minutesLabel}" and "${part}"`);
      minutesLabel = part;
    } else {
      for (const theme of part.split(',')) {
        const trimmed = theme.trim();
        if (trimmed) themes.push(trimmed);
      }
    }
  }

  if (!levelLabel) fail(`${ctx}: Tags is missing a Core/Senior/Staff level: "${oneLine(raw)}"`);
  if (!minutesLabel) fail(`${ctx}: Tags is missing a suggested-minutes part: "${oneLine(raw)}"`);
  if (themes.length === 0) fail(`${ctx}: Tags is missing themes: "${oneLine(raw)}"`);

  const levels = levelLabel.split('/');
  const difficulty = levels[levels.length - 1];
  if (!DIFFICULTIES.has(difficulty)) fail(`${ctx}: invalid difficulty "${difficulty}"`);

  const range = (minutesLabel.match(/\d+/g) ?? []).map(Number);
  if (range.length === 0) fail(`${ctx}: cannot parse minutes from "${minutesLabel}"`);
  if (range.length > 2) fail(`${ctx}: unexpected minute range "${minutesLabel}"`);
  const minutes = range[0];
  if (!Number.isInteger(minutes) || minutes <= 0) fail(`${ctx}: invalid minutes "${minutesLabel}"`);
  if (range.length === 2 && range[1] <= minutes) fail(`${ctx}: invalid minute range "${minutesLabel}"`);

  return { tags: themes, difficulty, minutes, difficultyLabel: levelLabel, minutesLabel };
}

/**
 * Collect bulleted/numbered list items. Supports "-", "*", "+" and "1." / "1)"
 * markers, plus wrapped continuation lines. List markers are stripped; inline
 * markdown inside items is preserved.
 */
function collectList(field, ctx) {
  const lines = [...(field.inline.trim() ? [field.inline] : []), ...field.lines];
  const items = [];
  let current = null;

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    const bullet = line.match(/^[-*+]\s+(.*)$/);
    const numbered = line.match(/^\d+[.)]\s+(.*)$/);
    if (bullet || numbered) {
      if (current !== null) items.push(current);
      current = (bullet ? bullet[1] : numbered[1]).trim();
    } else if (current !== null) {
      current += ` ${line}`;
    } else {
      // A plain paragraph in a list block; keep it as one item.
      current = line;
    }
  }
  if (current !== null) items.push(current);

  const cleaned = items.map((item) => unescapeMarkdown(item).trim()).filter(Boolean);
  if (cleaned.length === 0) fail(`${ctx}: expected list items in "**${field.label}:**" but found none`);
  return cleaned;
}

/**
 * Split a Red flags line into habits on semicolons outside double quotes and
 * backtick code spans, then strip trailing sentence punctuation consistently.
 */
function splitRedFlags(raw, ctx) {
  const text = oneLine(raw);
  const parts = [];
  let buffer = '';
  let inDoubleQuote = false;
  let inCode = false;

  for (const ch of text) {
    if (inCode) {
      buffer += ch;
      if (ch === '`') inCode = false;
      continue;
    }
    if (ch === '`') {
      inCode = true;
      buffer += ch;
      continue;
    }
    if (ch === '"') {
      inDoubleQuote = !inDoubleQuote;
      buffer += ch;
      continue;
    }
    if (ch === ';' && !inDoubleQuote) {
      parts.push(buffer);
      buffer = '';
      continue;
    }
    buffer += ch;
  }
  parts.push(buffer);

  if (inDoubleQuote) fail(`${ctx}: unbalanced double quote in Red flags`);
  if (inCode) fail(`${ctx}: unbalanced backtick in Red flags`);

  const items = parts
    .map((part) => unescapeMarkdown(part).trim().replace(/[.;]+$/, '').trim())
    .filter(Boolean);
  if (items.length === 0) fail(`${ctx}: Red flags produced no items`);
  return items;
}

/** Extract markdown links from a Related reading line. */
function parseRelatedReading(raw, ctx) {
  const text = oneLine(raw);
  const links = [...text.matchAll(/\[([^\]]+)\]\(([^)]+)\)/g)].map(
    (match) => `[${match[1]}](${match[2]})`,
  );
  const remainder = text.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '').replace(/[\s,.;:]/g, '');
  if (remainder) fail(`${ctx}: unexpected non-link text in Related reading: "${remainder}"`);
  if (links.length === 0) fail(`${ctx}: Related reading has no markdown links`);
  return links;
}

// ---------------------------------------------------------------------------
// Question builders
// ---------------------------------------------------------------------------

const BASE_KEYS = ['Tags', 'Related reading'];

function toQuestion({ id, title, source, section, meta, prompt, answer, deeper, followUps, redFlags, relatedReading }) {
  const question = {
    id,
    title,
    prompt,
    tags: meta.tags,
    difficulty: meta.difficulty,
    minutes: meta.minutes,
    minutesLabel: meta.minutesLabel,
  };
  if (meta.difficultyLabel !== meta.difficulty) question.difficultyLabel = meta.difficultyLabel;
  Object.assign(question, {
    source: source.source,
    sourceTopicId: source.sourceTopicId,
    section,
    answer,
    deeper,
    followUps,
    redFlags,
    relatedReading,
  });
  return question;
}

/**
 * Build a question from the primary AI Interview Question Bank.
 *
 * Standard Qs:       Scenario -> prompt, Model answer -> answer, Go deeper -> deeper.
 * Design prompts:    Interviewer prompt -> prompt, whiteboard model answer -> answer;
 *                    Clarify / architecture / evaluation / tradeoff blocks -> deeper.
 * Behavioral Qs:     the quoted H3 heading is the interviewer's prompt; the
 *                    "Scenario" note and Go deeper bullets -> deeper.
 */
function buildPrimary(block, parsed, ctx, source, id) {
  const fields = parseFields(block, ctx);
  const byBase = indexFields(fields, ctx);
  const title = cleanProse(parsed.rawTitle);
  const meta = parseTags(fieldText(requireField(byBase, 'Tags', ctx)), ctx);
  const relatedReading = parseRelatedReading(fieldText(requireField(byBase, 'Related reading', ctx)), ctx);

  let prompt;
  let answer;
  let followUps = [];
  let redFlags = [];
  const deeper = [];
  const consumed = new Set(BASE_KEYS);

  const interviewer = byBase.get('Interviewer prompt');
  const blueprint = byBase.get('Answer blueprint');
  const scenario = byBase.get('Scenario');

  if (interviewer) {
    // System-design prompts: the Interviewer prompt is the scenario text.
    const modelAnswer = requireField(byBase, 'Model answer', ctx);
    prompt = cleanProse(fieldText(interviewer));
    answer = cleanProse(fieldText(modelAnswer));
    consumed.add('Interviewer prompt');
    consumed.add('Model answer');
    for (const field of fields) {
      if (LIST_SUPPORT_LABELS.has(field.base)) {
        for (const item of collectList(field, `${ctx} [${field.label}]`)) {
          deeper.push(`**${field.base}:** ${item}`);
        }
        consumed.add(field.base);
      } else if (TEXT_SUPPORT_LABELS.has(field.base)) {
        deeper.push(`**${field.base}:** ${cleanProse(fieldText(field))}`);
        consumed.add(field.base);
      }
    }
    // Design prompts have no standalone "Follow-up twists" or "Red flags"
    // blocks in the source; their tradeoff/follow-up guidance stays in deeper.
    // Keep the optional arrays present (empty) for a uniform record shape.
    const promptTwists = byBase.get('Follow-up twists');
    if (promptTwists) {
      followUps = collectList(promptTwists, `${ctx} [Follow-up twists]`);
      consumed.add('Follow-up twists');
    }
    const promptFlags = byBase.get('Red flags');
    if (promptFlags) {
      redFlags = splitRedFlags(fieldText(promptFlags), `${ctx} [Red flags]`);
      consumed.add('Red flags');
    }
  } else if (blueprint) {
    // Behavioral questions: the H3 heading is the spoken interviewer prompt.
    if (!scenario) fail(`${ctx}: behavioral question is missing its Scenario note`);
    prompt = title;
    answer = cleanProse(fieldText(blueprint));
    deeper.push(`**Scenario:** ${cleanProse(fieldText(scenario))}`);
    const goDeeper = requireField(byBase, 'Go deeper', ctx);
    deeper.push(...collectList(goDeeper, `${ctx} [${goDeeper.label}]`));
    consumed.add('Answer blueprint');
    consumed.add('Scenario');
    consumed.add('Go deeper');

    followUps = collectList(requireField(byBase, 'Follow-up twists', ctx), `${ctx} [Follow-up twists]`);
    redFlags = splitRedFlags(fieldText(requireField(byBase, 'Red flags', ctx)), `${ctx} [Red flags]`);
    consumed.add('Follow-up twists');
    consumed.add('Red flags');
  } else {
    if (!scenario) fail(`${ctx}: missing required field "**Scenario:**"`);
    const modelAnswer = requireField(byBase, 'Model answer', ctx);
    const goDeeper = requireField(byBase, 'Go deeper', ctx);
    prompt = cleanProse(fieldText(scenario));
    answer = cleanProse(fieldText(modelAnswer));
    deeper.push(...collectList(goDeeper, `${ctx} [${goDeeper.label}]`));
    consumed.add('Scenario');
    consumed.add('Model answer');
    consumed.add('Go deeper');

    followUps = collectList(requireField(byBase, 'Follow-up twists', ctx), `${ctx} [Follow-up twists]`);
    redFlags = splitRedFlags(fieldText(requireField(byBase, 'Red flags', ctx)), `${ctx} [Red flags]`);
    consumed.add('Follow-up twists');
    consumed.add('Red flags');
  }

  for (const field of fields) {
    if (!consumed.has(field.base)) fail(`${ctx}: field "**${field.label}:**" was not mapped into the output`);
  }

  return toQuestion({ id, title, source, section: block.h2, meta, prompt, answer, deeper, followUps, redFlags, relatedReading });
}

/**
 * Build a question from the Production AI interview scenario bank.
 *
 * Scenario -> prompt, Strong answer -> answer (one paragraph per bullet),
 * "What they/you are testing" + any extra explanatory blocks -> deeper,
 * Follow-up twists -> followUps, Red flags -> redFlags, Related reading -> links.
 */
function buildProduction(block, parsed, ctx, source, id) {
  const fields = parseFields(block, ctx);
  const byBase = indexFields(fields, ctx);
  const title = cleanProse(parsed.rawTitle);
  const meta = parseTags(fieldText(requireField(byBase, 'Tags', ctx)), ctx);
  const relatedReading = parseRelatedReading(fieldText(requireField(byBase, 'Related reading', ctx)), ctx);
  const consumed = new Set([...BASE_KEYS, 'Scenario', 'Strong answer', 'Follow-up twists', 'Red flags']);

  const prompt = cleanProse(fieldText(requireField(byBase, 'Scenario', ctx)));
  const strongAnswer = collectList(requireField(byBase, 'Strong answer', ctx), `${ctx} [Strong answer]`);
  const answer = strongAnswer.join('\n\n');
  const followUps = collectList(requireField(byBase, 'Follow-up twists', ctx), `${ctx} [Follow-up twists]`);
  const redFlags = splitRedFlags(fieldText(requireField(byBase, 'Red flags', ctx)), `${ctx} [Red flags]`);

  const deeper = [];
  for (const field of fields) {
    if (TESTING_LABELS.has(field.base) || TEXT_SUPPORT_LABELS.has(field.base)) {
      deeper.push(`**${field.base}:** ${cleanProse(fieldText(field))}`);
      consumed.add(field.base);
    }
  }
  for (const field of fields) {
    if (!consumed.has(field.base)) fail(`${ctx}: field "**${field.label}:**" was not mapped into the output`);
  }

  return toQuestion({ id, title, source, section: block.h2, meta, prompt, answer, deeper, followUps, redFlags, relatedReading });
}

// ---------------------------------------------------------------------------
// Source extraction
// ---------------------------------------------------------------------------

function extractSource(source) {
  const absPath = join(ROOT, source.file);
  const lines = readFileSync(absPath, 'utf8').split(/\r?\n/);

  const blocks = [];
  let h2 = '';
  let current = null;

  lines.forEach((line, index) => {
    if (/^## /.test(line)) {
      h2 = line.slice(3).trim();
      current = null;
      return;
    }
    if (/^### /.test(line)) {
      current = null;
      const heading = line.slice(4).trim();
      const parsed = parseQuestionHeading(heading, source.style);
      if (parsed) {
        current = { h2, heading, parsed, start: index + 1, lines: [] };
        blocks.push(current);
      }
      return;
    }
    if (!current) return;
    // A horizontal rule closes the question block (the next one starts at the
    // following H3); it is not part of the Related reading line.
    if (/^---\s*$/.test(line)) {
      current = null;
      return;
    }
    current.lines.push(line);
  });

  assert(
    blocks.length === source.expectedQuestions,
    `${source.file}: found ${blocks.length} question blocks but expected ${source.expectedQuestions}. ` +
      'The source note changed; review scripts/extract-questions.mjs before regenerating.',
  );

  const questions = [];
  for (const block of blocks) {
    const ctx = `${source.file}:${block.start} (${block.heading})`;
    assert(block.h2, `${ctx}: question appears before any H2 section heading`);
    const id =
      block.parsed.kind === 'q'
        ? `${source.idPrefix}-q${block.parsed.number}`
        : `${source.idPrefix}-prompt-${block.parsed.number}`;
    const build = source.style === 'primary' ? buildPrimary : buildProduction;
    questions.push(build(block, block.parsed, ctx, source, id));
  }
  return questions;
}

// ---------------------------------------------------------------------------
// Output invariants
// ---------------------------------------------------------------------------

const LABEL_RESIDUE_RE = /^\s*\*\*[^*\n]+:\*\*/m;
const HEADING_RESIDUE_RE = /^\s*#{1,6}\s/m;

function checkQuestion(q) {
  const where = `questions.generated.json (${q.id})`;
  assert(typeof q.id === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(q.id), `${where}: id must be kebab-case`);
  for (const key of ['title', 'prompt', 'answer', 'source', 'sourceTopicId', 'section']) {
    assert(typeof q[key] === 'string' && q[key].trim().length > 0, `${where}: ${key} must be a non-empty string`);
  }
  assert(q.prompt.length >= 15, `${where}: prompt is too short (${q.prompt.length} chars)`);
  assert(q.answer.length >= 40, `${where}: answer is too short (${q.answer.length} chars)`);
  assert(!q.prompt.startsWith('"') && !q.prompt.endsWith('"'), `${where}: prompt still has wrapping quotes`);
  assert(!q.answer.startsWith('"') && !q.answer.endsWith('"'), `${where}: answer still has wrapping quotes`);
  assert(!LABEL_RESIDUE_RE.test(q.prompt), `${where}: prompt contains a leftover field label`);
  assert(!LABEL_RESIDUE_RE.test(q.answer), `${where}: answer contains a leftover field label`);
  assert(!/^\*\*Tags:\*\*/.test(q.answer), `${where}: answer contains a leftover Tags label`);
  assert(!HEADING_RESIDUE_RE.test(q.prompt) && !HEADING_RESIDUE_RE.test(q.answer), `${where}: heading markup in prompt/answer`);

  assert(Array.isArray(q.tags) && q.tags.length > 0, `${where}: tags must be a non-empty array`);
  assert(q.tags.every((tag) => typeof tag === 'string' && tag.trim().length > 0), `${where}: tags must be non-empty strings`);
  assert(DIFFICULTIES.has(q.difficulty), `${where}: difficulty must be Core | Senior | Staff, got ${q.difficulty}`);
  if (q.difficultyLabel !== undefined) {
    assert(/^(?:Core|Senior|Staff)(?:\/(?:Core|Senior|Staff))?$/.test(q.difficultyLabel), `${where}: bad difficultyLabel`);
  }
  assert(Number.isInteger(q.minutes) && q.minutes > 0, `${where}: minutes must be a positive integer`);
  if (q.minutesLabel !== undefined) {
    assert(typeof q.minutesLabel === 'string' && /\d/.test(q.minutesLabel), `${where}: bad minutesLabel`);
  }

  for (const key of ['deeper', 'followUps', 'redFlags', 'relatedReading']) {
    const value = q[key];
    assert(Array.isArray(value), `${where}: ${key} must be an array`);
    assert(
      value.every((item) => typeof item === 'string' && item.trim().length > 0),
      `${where}: ${key} must contain non-empty strings`,
    );
  }
  // Follow-up twists and red flags are optional in the Question shape and the
  // three design prompts have no standalone source blocks for them; deeper
  // notes and related reading are always expected from both banks.
  for (const key of ['deeper', 'relatedReading']) {
    assert(q[key].length > 0, `${where}: ${key} must be non-empty`);
  }
  assert(
    q.relatedReading.every((item) => /^\[[^\]]+\]\([^)]+\)$/.test(item)),
    `${where}: relatedReading entries must be markdown links`,
  );
  assert(q.redFlags.every((item) => !/[.;]$/.test(item)), `${where}: redFlags should not end with trailing punctuation`);
  for (const key of ['deeper', 'followUps', 'redFlags', 'relatedReading']) {
    assert(
      q[key].every((item) => !HEADING_RESIDUE_RE.test(item) && !/^\s*---\s*$/m.test(item)),
      `${where}: ${key} contains heading or horizontal-rule markup`,
    );
  }
}

function summarize(questions, source) {
  const sections = new Map();
  for (const q of questions) sections.set(q.section, (sections.get(q.section) ?? 0) + 1);
  const levels = new Map();
  for (const q of questions) levels.set(q.difficultyLabel ?? q.difficulty, (levels.get(q.difficultyLabel ?? q.difficulty) ?? 0) + 1);
  return { sections, levels };
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

function main() {
  const questions = [];
  const summaries = [];

  for (const source of SOURCES) {
    const extracted = extractSource(source);
    summaries.push({ source, questions: extracted, ...summarize(extracted, source) });
    questions.push(...extracted);
  }

  const seen = new Map();
  for (const q of questions) {
    if (seen.has(q.id)) fail(`duplicate question id "${q.id}" (${seen.get(q.id)} and ${q.section})`);
    seen.set(q.id, q.section);
    checkQuestion(q);
  }

  const doc = { questions };
  mkdirSync(dirname(OUTPUT), { recursive: true });
  writeFileSync(OUTPUT, `${JSON.stringify(doc, null, 2)}\n`, 'utf8');

  console.log(`Wrote ${questions.length} extracted questions to ${relative(ROOT, OUTPUT)}`);
  for (const summary of summaries) {
    console.log(`\n${summary.source.source} (${summary.source.file}): ${summary.questions.length} questions`);
    for (const [section, count] of summary.sections) console.log(`  ${String(count).padStart(2)}  ${section}`);
    const levels = [...summary.levels.entries()].map(([level, count]) => `${level} ${count}`).join(', ');
    console.log(`  levels: ${levels}`);
  }
}

try {
  main();
} catch (error) {
  console.error(`extract-questions failed: ${error.message}`);
  process.exitCode = 1;
}
