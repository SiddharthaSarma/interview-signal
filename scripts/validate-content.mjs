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

// Topic ids straight from the source of truth in src/data/topics.ts.
const topicsSource = readFileSync(join(root, 'src/data/topics.ts'), 'utf8');
const metaBlock = topicsSource.split('const TOPIC_META')[1]?.split('const CATEGORY_ORDER')[0] ?? '';
const topicIds = new Set([...metaBlock.matchAll(/\bid:\s*'([^']+)'/g)].map((m) => m[1]));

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

function checkQuestion(q, where, { authored }) {
  if (!q || typeof q !== 'object') return fail(`${where}: question must be an object`);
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
}

function checkVisual(v, where) {
  if (!v || typeof v !== 'object') return fail(`${where}: visual must be an object`);
  if (!validVisuals.has(v.kind)) return fail(`${where}: unknown visual kind "${v.kind}"`);
  if (!v.title) fail(`${where}: visual missing title`);
  if (v.kind === 'chain') {
    if (!Array.isArray(v.steps) || v.steps.length < 3 || v.steps.length > 5) fail(`${where}: chain needs 3–5 steps`);
    if (v.steps?.some((s) => typeof s !== 'string' || s.length > 42)) warn(`${where}: chain steps should be short strings (≤ 42 chars)`);
  }
  if (v.kind === 'steps') {
    if (!Array.isArray(v.items) || v.items.length < 3 || v.items.length > 4) fail(`${where}: steps visual needs 3–4 items`);
    for (const item of v.items ?? []) {
      if (!item.label || !item.text) fail(`${where}: each step needs label + text`);
    }
  }
  if (v.kind === 'compare') {
    for (const side of ['left', 'right']) {
      if (!v[side]?.label || !Array.isArray(v[side]?.items) || v[side].items.length < 2) {
        fail(`${where}: compare.${side} needs label + at least 2 items`);
      }
    }
  }
  if (v.kind === 'formula') {
    if (!v.expression || !v.caption) fail(`${where}: formula needs expression + caption`);
    if (v.legend !== undefined && !Array.isArray(v.legend)) fail(`${where}: formula legend must be an array`);
  }
  if (v.kind === 'code') {
    if (!v.code || !v.language) fail(`${where}: code visual needs language + code`);
    if (v.code && v.code.split('\n').length > 14) warn(`${where}: code visual is longer than 14 lines`);
  }
}

function checkLesson(lesson, track, expectedIds, fileLabel) {
  const where = `${fileLabel} :: ${lesson.id ?? '?'}`;
  if (!lesson.id) return fail(`${where}: missing id`);
  if (!expectedIds.has(lesson.id)) {
    fail(`${where}: lesson id is not mapped in tracks.json for track ${track.id}`);
    return;
  }
  expectedIds.delete(lesson.id);
  if (!topicIds.has(lesson.topicId)) fail(`${where}: unknown topicId "${lesson.topicId}"`);
  for (const key of ['title', 'promise', 'mentalModel']) {
    if (!lesson[key] || lesson[key].length < 8) fail(`${where}: ${key} is missing or too short`);
  }
  if (typeof lesson.minutes !== 'number') fail(`${where}: minutes must be a number`);
  if (!validDifficulty.has(lesson.level)) fail(`${where}: level must be Core | Senior | Staff`);

  if (!Array.isArray(lesson.sections) || lesson.sections.length < 3 || lesson.sections.length > 5) {
    fail(`${where}: sections must contain 3–5 entries`);
  }
  let visualCount = 0;
  let calloutCount = 0;
  for (const [i, s] of (lesson.sections ?? []).entries()) {
    const sw = `${where} section ${i + 1}`;
    if (!s.title) fail(`${sw}: missing title`);
    if (!Array.isArray(s.body) || s.body.length < 2) fail(`${sw}: body must have at least 2 paragraphs`);
    if (s.body?.some((p) => typeof p !== 'string' || p.length < 20)) fail(`${sw}: body paragraphs must be strings (≥ 20 chars)`);
    if (s.bullets !== undefined && (!Array.isArray(s.bullets) || s.bullets.length < 2)) fail(`${sw}: bullets must be an array of ≥ 2 strings`);
    if (s.callout) {
      calloutCount++;
      if (!validCallouts.has(s.callout.kind) || !s.callout.title || !s.callout.text) fail(`${sw}: callout needs kind (signal|trap|tip), title, text`);
    }
    if (s.visual) {
      visualCount++;
      checkVisual(s.visual, sw);
    }
  }
  if (visualCount < 1) fail(`${where}: needs at least 1 visual explainer`);
  if (calloutCount < 1) fail(`${where}: needs at least 1 callout`);
  if (visualCount < 2) warn(`${where}: only ${visualCount} visual explainer(s); aim for 2`);

  if (!lesson.lens) fail(`${where}: missing lens`);
  else {
    for (const key of ['questionId', 'why', 'trap']) {
      if (!lesson.lens[key] || typeof lesson.lens[key] !== 'string') fail(`${where}: lens.${key} missing`);
    }
    for (const key of ['listenFor', 'skeleton']) {
      if (!Array.isArray(lesson.lens[key]) || lesson.lens[key].length < 2) fail(`${where}: lens.${key} needs at least 2 strings`);
    }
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
    if (!c.prompt) fail(`${cw}: missing prompt`);
    if (!Array.isArray(c.options) || c.options.length < 3 || c.options.length > 5) fail(`${cw}: options must have 3–5 entries`);
    if (new Set(c.options).size !== c.options?.length) fail(`${cw}: duplicate options`);
    if (!Number.isInteger(c.answer) || c.answer < 0 || c.answer >= (c.options?.length ?? 0)) fail(`${cw}: answer index out of range`);
    if (!c.explanation) fail(`${cw}: missing explanation`);
  }

  if (!Array.isArray(lesson.cards) || lesson.cards.length < 3 || lesson.cards.length > 6) {
    fail(`${where}: cards must contain 3–6 entries`);
  }
  for (const [i, c] of (lesson.cards ?? []).entries()) {
    if (!c.front || !c.back) fail(`${where} card ${i + 1}: front and back required`);
  }
}

let lessonCount = 0;
const seenQuestionIds = new Map();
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
    }
  }
  for (const missing of expectedIds) fail(`tracks/${trackId}.json: lesson "${missing}" is mapped in tracks.json but missing from the file`);
}

// Optional extracted bank (built by scripts/extract-questions.mjs).
let bankCount = 0;
const bankPath = join(contentDir, 'questions.generated.json');
if (existsSync(bankPath)) {
  const bank = readJson(bankPath);
  if (!bank?.questions) fail('questions.generated.json: missing { questions: [] }');
  for (const [i, q] of (bank?.questions ?? []).entries()) {
    checkQuestion(q, `questions.generated.json [${i}]`, { authored: false });
    if (seenQuestionIds.has(q.id)) fail(`duplicate question id "${q.id}" (${seenQuestionIds.get(q.id)} and extracted bank)`);
    seenQuestionIds.set(q.id, 'extracted');
    bankCount++;
  }
  if (bankCount === 0) warn('questions.generated.json exists but has no questions');
} else {
  warn('questions.generated.json not built yet (run scripts/extract-questions.mjs)');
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

console.log(`Track validation: ${tracks.size} tracks, ${lessonCount}/${allLessonIds.size} lessons, ${authoredQuestionCount} authored questions, ${totalCards} cards`);
if (bankCount) console.log(`Extracted bank: ${bankCount} questions`);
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
