#!/usr/bin/env node
/**
 * Deterministically extract Signal's structured question bank from the curated
 * AI interview markdown notes. No external dependencies.
 *
 * Sources (curated raw notes kept under scripts/sources/):
 *   1. scripts/sources/ai-interview-questions.md            -> 55 Qs + 7 design prompts
 *   2. scripts/sources/ai-production-interview-questions.md -> 28 constrained scenarios
 *
 * Taxonomy (RP-02): every extracted question carries a domain, format, L1-L4
 * rubric level and role list. New raw-bank questions declare these with the
 * optional **Domain:** / **Format:** / **Roles:** / **Family:** / **Variant of:**
 * fields; legacy questions derive the same metadata from their section and
 * Tags label. The shared rubric and mapping rules live in
 * docs/ai-question-taxonomy.md and are enforced here and in validate-content.mjs.
 *
 * The primary bank's "How to Use", "Abbreviations", "Questions to Ask the
 * Interviewer", "Red-Flag Answers", and "Final Checklist" sections are not
 * questions and are intentionally skipped. The production bank's two design
 * rounds, rubric, checklist, and reading list are also not in the per-question
 * shape and are skipped (they are reference/design material, not Q+A records).
 * Track 6 of the production bank adds timed staff scenario records (Q26-Q28);
 * the two reference design rounds remain prose and are intentionally not
 * extracted.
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
    expectedQuestions: 62, // Q1-Q55 plus Prompt 1-Prompt 7
  },
  {
    key: 'production',
    file: 'scripts/sources/ai-production-interview-questions.md',
    source: 'Production AI Interview Questions — Scenario Bank',
    sourceTopicId: 'ai-production-questions', // matching topic id in src/data/topics.ts
    idPrefix: 'ai-production',
    style: 'production',
    expectedQuestions: 28, // Q1-Q25 plus Track 6 staff scenarios Q26-Q28
  },
];

const DIFFICULTIES = new Set(['Core', 'Senior', 'Staff']);

// Shared four-axis taxonomy (keep in step with src/studio/types.ts,
// src/studio/content.ts, scripts/validate-content.mjs and
// docs/ai-question-taxonomy.md).
const DOMAINS = new Set([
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
const FORMATS = new Set([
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
const LEVELS = new Set(['L1', 'L2', 'L3', 'L4']);
const ROLES = new Set([
  'ml-engineer',
  'ai-engineer',
  'applied-scientist',
  'fullstack-ai',
  'inference-platform',
  'leadership',
  'research',
]);

// Sections/tracks that existed before RP-02 carry no **Domain:** field; their
// domain is derived from where the question lives in the raw bank. New sections
// (e.g. production Track 6) must declare **Domain:** explicitly.
const SECTION_DOMAINS = {
  'ML Fundamentals': 'ml-data-stats',
  'Deep Learning': 'dl-llm-foundations',
  'LLM Fundamentals': 'dl-llm-foundations',
  'Prompting and Tool Use': 'prompting-tools',
  RAG: 'retrieval-rag',
  'Agents and Workflows': 'agents-harness',
  'Agent Harness': 'agents-harness',
  'LangChain and LangGraph': 'agents-harness',
  'Fine-Tuning': 'dl-llm-foundations',
  Evaluation: 'evaluation-experiments',
  'AI System Design': 'ml-ai-system-design',
  'MLOps and Production': 'production-security-cost',
  'Safety, Privacy, and Reliability': 'production-security-cost',
  'Behavioral and Project Deep Dives': 'behavioral-leadership',
  'Track 1: Reliability, Latency, and Scale': 'production-security-cost',
  'Track 2: Cost, Capacity, and Inference Economics': 'inference',
  'Track 3: Deployment, Upgrades, and Rollback': 'production-security-cost',
  'Track 4: Observability and Incident Response': 'production-security-cost',
  'Track 5: Security, Privacy, and Governance': 'production-security-cost',
};

// Default role lists per domain for legacy questions that carry no **Roles:**.
const DOMAIN_ROLES = {
  'ml-data-stats': ['ml-engineer', 'applied-scientist'],
  'dl-llm-foundations': ['ml-engineer', 'ai-engineer', 'applied-scientist'],
  'prompting-tools': ['ai-engineer', 'fullstack-ai'],
  'retrieval-rag': ['ai-engineer', 'fullstack-ai', 'ml-engineer'],
  'agents-harness': ['ai-engineer', 'fullstack-ai'],
  'evaluation-experiments': ['applied-scientist', 'ml-engineer', 'ai-engineer'],
  'production-security-cost': ['ai-engineer', 'ml-engineer', 'fullstack-ai', 'inference-platform'],
  'ml-ai-system-design': ['ai-engineer', 'ml-engineer', 'fullstack-ai'],
  inference: ['inference-platform', 'ml-engineer', 'ai-engineer'],
  'behavioral-leadership': ['leadership'],
};

// Formats whose Senior prompts demonstrate independent ownership (L3) rather
// than bounded implementation/diagnosis (L2), and whose Senior/Staff prompts
// demonstrate cross-team leadership (L4) rather than the L3 bridge.
const SENIOR_L3_FORMATS = new Set(['design', 'incident', 'project-deep-dive', 'hands-on-lab', 'behavioral']);
const SENIOR_STAFF_L4_FORMATS = new Set(['design', 'behavioral', 'project-deep-dive', 'hands-on-lab']);

/**
 * Shared L1-L4 rubric mapping. The same rules are applied to both banks and
 * validated again in scripts/validate-content.mjs:
 *   Core            -> L1 (fundamentals, identical meaning in both banks)
 *   Core/Senior     -> L2 (bridge: fundamentals with production exposure)
 *   Senior          -> L2 (explain/derive/code/trace-debug) or L3 (owns a
 *                      scenario, incident, design, behavioral or project story)
 *   Senior/Staff    -> L3 (implementation/diagnosis bridge) or L4 (design,
 *                      behavioral or project story evidence at staff scope)
 *   Staff           -> L4 (leads across teams)
 * The legacy `difficulty` value remains the highest label named; the mapped
 * rubric level is emitted separately as `level`.
 */
function deriveLevel(levelLabel, format, ctx = 'question') {
  if (!LEVEL_LABEL_RE.test(levelLabel)) fail(`${ctx}: cannot map level label "${levelLabel}"`);
  if (levelLabel === 'Core') return 'L1';
  if (levelLabel === 'Core/Senior') return 'L2';
  if (levelLabel === 'Senior') return SENIOR_L3_FORMATS.has(format) ? 'L3' : 'L2';
  if (levelLabel === 'Senior/Staff') return SENIOR_STAFF_L4_FORMATS.has(format) ? 'L4' : 'L3';
  if (levelLabel === 'Staff') return 'L4';
  fail(`${ctx}: cannot map level label "${levelLabel}"`);
}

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

/**
 * Text of a labeled field joined from its inline remainder and continuation
 * lines. Prose lines become paragraphs separated by a blank line; fenced code
 * blocks (for coding questions in `Model answer`) keep their raw line breaks and
 * indentation so the code stays runnable-looking when rendered by marked.
 */
function fieldText(field) {
  const parts = [field.inline, ...field.lines];
  const chunks = [];
  let prose = [];
  let code = [];
  let inCode = false;

  const flushProse = () => {
    if (prose.length > 0) chunks.push(prose.join('\n\n'));
    prose = [];
  };
  const flushCode = () => {
    if (code.length > 0) chunks.push(code.join('\n'));
    code = [];
  };

  for (const raw of parts) {
    const trimmed = raw.trim();
    if (!inCode) {
      if (trimmed.startsWith('```')) {
        flushProse();
        inCode = true;
        code.push(raw);
        continue;
      }
      if (trimmed) prose.push(trimmed);
      continue;
    }
    code.push(raw);
    if (trimmed.startsWith('```')) {
      flushCode();
      inCode = false;
    }
  }
  if (inCode) fail(`unbalanced code fence in field "**${field.label}:**"`);
  flushProse();
  flushCode();
  return chunks.join('\n\n');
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

// Optional RP-02 taxonomy fields. They live in the raw bank (source of truth)
// next to **Tags:**; absent fields are derived by the rules above.
const META_LABELS = new Set(['Domain', 'Format', 'Roles', 'Family', 'Variant of']);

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
  ...META_LABELS,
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
// Taxonomy metadata parsing (RP-02)
// ---------------------------------------------------------------------------

const KEBAB_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const LEVEL_LABEL_RE = /^(?:Core|Senior|Staff)(?:\/(?:Core|Senior|Staff))?$/;

/** Read the optional explicit taxonomy fields; typoed values fail loudly. */
function parseMetadata(byBase, ctx) {
  const meta = {};

  const single = (base, allowed, key) => {
    const field = byBase.get(base);
    if (!field) return;
    const value = oneLine(fieldText(field));
    if (!value) fail(`${ctx}: "**${base}:**" must not be empty`);
    if (allowed && !allowed(value)) fail(`${ctx}: invalid ${key} "${value}"`);
    meta[key] = value;
  };

  single('Domain', (value) => DOMAINS.has(value), 'domain');
  single('Format', (value) => FORMATS.has(value), 'format');
  single('Family', (value) => KEBAB_RE.test(value), 'familyId');
  single('Variant of', (value) => KEBAB_RE.test(value), 'variantOf');

  const rolesField = byBase.get('Roles');
  if (rolesField) {
    const parts = oneLine(fieldText(rolesField))
      .split(/\s*,\s*/)
      .map((part) => part.trim())
      .filter(Boolean);
    if (parts.length === 0) fail(`${ctx}: "**Roles:**" must list at least one role`);
    for (const role of parts) {
      if (!ROLES.has(role)) fail(`${ctx}: unknown role "${role}" in "**Roles:**"`);
    }
    if (new Set(parts).size !== parts.length) fail(`${ctx}: duplicate role in "**Roles:**"`);
    meta.roles = parts;
  }

  if (meta.variantOf && !meta.familyId) {
    fail(`${ctx}: "**Variant of:**" requires a "**Family:**" field`);
  }
  return meta;
}

function deriveDomain(meta, section, ctx) {
  if (meta.domain) return meta.domain;
  const domain = SECTION_DOMAINS[section];
  if (!domain) {
    fail(`${ctx}: no "**Domain:**" field and section "${section}" has no default domain`);
  }
  return domain;
}

function deriveFormat(meta, kind, section) {
  if (meta.format) return meta.format;
  if (kind === 'prompt') return 'design';
  if (section === 'AI System Design') return 'design';
  if (section === 'Behavioral and Project Deep Dives') return 'behavioral';
  return 'explain';
}

function deriveRoles(meta, domain) {
  return meta.roles ?? [...DOMAIN_ROLES[domain]];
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

function toQuestion({
  id,
  title,
  source,
  section,
  kind,
  ctx,
  meta,
  metaOverrides,
  prompt,
  answer,
  deeper,
  followUps,
  redFlags,
  relatedReading,
}) {
  const format = deriveFormat(metaOverrides, kind, section);
  const domain = deriveDomain(metaOverrides, section, ctx);
  const level = deriveLevel(meta.difficultyLabel, format, ctx);
  const roles = deriveRoles(metaOverrides, domain);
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
  Object.assign(question, { domain, format, level, roles });
  if (metaOverrides.familyId) question.familyId = metaOverrides.familyId;
  if (metaOverrides.variantOf) question.variantOf = metaOverrides.variantOf;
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
  const metaOverrides = parseMetadata(byBase, ctx);

  let prompt;
  let answer;
  let followUps = [];
  let redFlags = [];
  const deeper = [];
  const consumed = new Set(BASE_KEYS);
  for (const base of META_LABELS) if (byBase.has(base)) consumed.add(base);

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

  return toQuestion({
    id,
    title,
    source,
    section: block.h2,
    kind: parsed.kind,
    ctx,
    meta,
    metaOverrides,
    prompt,
    answer,
    deeper,
    followUps,
    redFlags,
    relatedReading,
  });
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
  const metaOverrides = parseMetadata(byBase, ctx);
  const consumed = new Set([...BASE_KEYS, 'Scenario', 'Strong answer', 'Follow-up twists', 'Red flags', ...META_LABELS]);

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

  return toQuestion({
    id,
    title,
    source,
    section: block.h2,
    kind: parsed.kind,
    ctx,
    meta,
    metaOverrides,
    prompt,
    answer,
    deeper,
    followUps,
    redFlags,
    relatedReading,
  });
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
  const fences = (q.answer.match(/^```/gm) ?? []).length;
  assert(fences % 2 === 0, `${where}: unbalanced code fence in answer`);

  assert(Array.isArray(q.tags) && q.tags.length > 0, `${where}: tags must be a non-empty array`);
  assert(q.tags.every((tag) => typeof tag === 'string' && tag.trim().length > 0), `${where}: tags must be non-empty strings`);
  assert(DIFFICULTIES.has(q.difficulty), `${where}: difficulty must be Core | Senior | Staff, got ${q.difficulty}`);
  if (q.difficultyLabel !== undefined) {
    assert(/^(?:Core|Senior|Staff)(?:\/(?:Core|Senior|Staff))?$/.test(q.difficultyLabel), `${where}: bad difficultyLabel`);
  }
  assert(DOMAINS.has(q.domain), `${where}: domain must be one of ${[...DOMAINS].join(', ')}, got ${q.domain}`);
  assert(FORMATS.has(q.format), `${where}: format must be one of ${[...FORMATS].join(', ')}, got ${q.format}`);
  assert(Array.isArray(q.roles) && q.roles.length > 0, `${where}: roles must be a non-empty array`);
  assert(
    q.roles.every((role) => typeof role === 'string' && ROLES.has(role)),
    `${where}: roles must be known role ids (${[...ROLES].join(', ')})`,
  );
  assert(new Set(q.roles).size === q.roles.length, `${where}: roles must not repeat`);
  const expectedLevel = deriveLevel(q.difficultyLabel ?? q.difficulty, q.format, where);
  assert(q.level === expectedLevel, `${where}: level ${q.level} does not match the shared rubric mapping (expected ${expectedLevel})`);
  assert(LEVELS.has(q.level), `${where}: level must be L1 | L2 | L3 | L4`);
  if (q.familyId !== undefined) {
    assert(typeof q.familyId === 'string' && KEBAB_RE.test(q.familyId), `${where}: familyId must be kebab-case`);
  }
  if (q.variantOf !== undefined) {
    assert(typeof q.variantOf === 'string' && KEBAB_RE.test(q.variantOf), `${where}: variantOf must be a question id`);
    assert(q.familyId !== undefined, `${where}: variantOf requires familyId`);
    assert(q.variantOf !== q.id, `${where}: variantOf must not point at itself`);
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
  const rubric = new Map();
  for (const q of questions) rubric.set(q.level, (rubric.get(q.level) ?? 0) + 1);
  const formats = new Map();
  for (const q of questions) formats.set(q.format, (formats.get(q.format) ?? 0) + 1);
  const domains = new Map();
  for (const q of questions) domains.set(q.domain, (domains.get(q.domain) ?? 0) + 1);
  return { sections, levels, rubric, formats, domains };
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

  // Family invariants: every family has exactly one canonical question (no
  // variantOf); every variant points at that canonical question in the same
  // family. A familyId with no variant is allowed (it is simply a singleton).
  const questionById = new Map(questions.map((q) => [q.id, q]));
  const canonicals = new Map();
  for (const q of questions) {
    if (q.familyId === undefined) continue;
    if (q.variantOf === undefined) {
      canonicals.set(q.familyId, [...(canonicals.get(q.familyId) ?? []), q.id]);
      continue;
    }
    const base = questionById.get(q.variantOf);
    if (!base) fail(`question ${q.id}: variantOf "${q.variantOf}" does not name a question in the bank`);
    if (base.familyId !== q.familyId) {
      fail(`question ${q.id}: family "${q.familyId}" does not match variantOf "${q.variantOf}" (family "${base.familyId}")`);
    }
    if (base.variantOf !== undefined) {
      fail(`question ${q.id}: variantOf "${q.variantOf}" is itself a variant; point at the family's canonical question`);
    }
  }
  for (const [familyId, ids] of canonicals) {
    if (ids.length !== 1) {
      fail(`family "${familyId}": expected exactly one canonical question (without **Variant of:**), found ${ids.length}: ${ids.join(', ')}`);
    }
  }
  for (const [familyId, ids] of canonicals) {
    if (ids.length === 1 && !questions.some((q) => q.familyId === familyId && q.variantOf !== undefined)) {
      // Singleton families are legal but should be intentional; surface them in the summary.
      console.log(`Note: family "${familyId}" currently has only its canonical question ${ids[0]}.`);
    }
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
    const rubric = [...summary.rubric.entries()].map(([level, count]) => `${level} ${count}`).join(', ');
    console.log(`  rubric: ${rubric}`);
    const formats = [...summary.formats.entries()].map(([format, count]) => `${format} ${count}`).join(', ');
    console.log(`  formats: ${formats}`);
    const domains = [...summary.domains.entries()].map(([domain, count]) => `${domain} ${count}`).join(', ');
    console.log(`  domains: ${domains}`);
  }
  const familyIds = new Set(questions.map((q) => q.familyId).filter(Boolean));
  console.log(`\nFamilies: ${familyIds.size} (${[...familyIds].sort().join(', ')})`);
}

try {
  main();
} catch (error) {
  console.error(`extract-questions failed: ${error.message}`);
  process.exitCode = 1;
}
