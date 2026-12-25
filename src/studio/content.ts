import tracksJson from '../content/tracks.json';
import { TOPICS } from '../data/topics';
import type { Category } from '../types';
import type {
  QuestionDomain,
  QuestionFormat,
  QuestionRole,
  QuestionRubricLevel,
  RawCard,
  RawLesson,
  RawQuestion,
  RawTrack,
  StudioCard,
  StudioLesson,
  StudioModule,
  StudioQuestion,
  StudioTrack,
} from './types';

const rawTracks = ((tracksJson as { tracks: RawTrack[] }).tracks ?? []).slice().sort((a, b) => a.order - b.order);

// Every authored track file is picked up eagerly. A missing file simply yields no lessons
// during development; scripts/validate-content.mjs is the gate that rejects incomplete tracks.
const trackModules = import.meta.glob('../content/tracks/*.json', {
  eager: true,
  import: 'default',
}) as Record<string, { lessons?: RawLesson[] } | undefined>;

// Extracted bank questions are optional at runtime so the UI can be built before extraction.
const bankModules = import.meta.glob('../content/questions.generated.json', {
  eager: true,
  import: 'default',
}) as Record<string, { questions?: RawQuestion[] } | undefined>;

const rawLessonsByTrack = new Map<string, RawLesson[]>();
for (const [path, mod] of Object.entries(trackModules)) {
  const match = path.match(/tracks\/([^/]+)\.json$/);
  if (!match) continue;
  rawLessonsByTrack.set(match[1], mod?.lessons ?? []);
}

// Only the five track-backed disciplines have a track. Archive-only topics
// (Basics, Career, and the archive-only topics in the other disciplines) have
// no track; bank questions are AI-only and always resolve to the AI track.
const CATEGORY_TO_TRACK: Partial<Record<Category, string>> = {
  DSA: 'dsa',
  LLD: 'lld',
  HLD: 'hld',
  AI: 'ai',
  Frontend: 'frontend',
};

const topicById = new Map(TOPICS.map((topic) => [topic.id, topic]));

/* ------------------------------------------------------------------ */
/* Question taxonomy (RP-02; mirror of scripts/extract-questions.mjs)  */
/* ------------------------------------------------------------------ */

export const QUESTION_DOMAIN_LABELS: Record<QuestionDomain, string> = {
  'ml-data-stats': 'ML, data & statistics',
  'dl-llm-foundations': 'DL & LLM foundations',
  'prompting-tools': 'Prompting & tools',
  'retrieval-rag': 'Retrieval & RAG',
  'agents-harness': 'Agents & harnesses',
  'evaluation-experiments': 'Evaluation & experiments',
  'production-security-cost': 'Production, security & cost',
  'ml-ai-system-design': 'ML/AI system design',
  inference: 'Inference',
  'behavioral-leadership': 'Behavioral & leadership',
};

export const QUESTION_FORMAT_LABELS: Record<QuestionFormat, string> = {
  explain: 'Explain',
  derive: 'Derivation',
  code: 'Coding',
  'trace-debug': 'Trace & debug',
  incident: 'Incident response',
  design: 'Design',
  'hands-on-lab': 'Hands-on lab',
  'project-deep-dive': 'Project deep dive',
  behavioral: 'Behavioral',
};

export const QUESTION_ROLE_LABELS: Record<QuestionRole, string> = {
  'ml-engineer': 'ML Engineer',
  'ai-engineer': 'AI/LLM Engineer',
  'applied-scientist': 'Applied Scientist',
  'fullstack-ai': 'Full-stack + AI',
  'inference-platform': 'Inference/Platform',
  leadership: 'Leadership',
  research: 'Research',
};

export const QUESTION_LEVEL_LABELS: Record<QuestionRubricLevel, string> = {
  L1: 'Explain',
  L2: 'Implement & diagnose',
  L3: 'Independently own',
  L4: 'Lead across teams',
};

const SENIOR_L3_FORMATS = new Set<QuestionFormat>(['design', 'incident', 'project-deep-dive', 'hands-on-lab', 'behavioral']);
const SENIOR_STAFF_L4_FORMATS = new Set<QuestionFormat>(['design', 'behavioral', 'project-deep-dive', 'hands-on-lab']);

/**
 * Derive the shared L1-L4 rubric level when a question (for example an authored
 * lesson question) has no explicit `level`. Mirrors deriveLevel in the extractor:
 * Core = L1, Core/Senior = L2, Senior = L2/L3 by format, Senior/Staff = L3/L4 by
 * format, Staff = L4. Bank questions always carry the emitted `level`.
 */
export function questionRubricLevel(question: Pick<RawQuestion, 'level' | 'difficulty' | 'difficultyLabel' | 'format'>): QuestionRubricLevel {
  if (question.level) return question.level;
  const label = question.difficultyLabel ?? question.difficulty ?? 'Core';
  const format = question.format ?? 'explain';
  if (label === 'Core') return 'L1';
  if (label === 'Core/Senior') return 'L2';
  if (label === 'Senior') return SENIOR_L3_FORMATS.has(format) ? 'L3' : 'L2';
  if (label === 'Senior/Staff') return SENIOR_STAFF_L4_FORMATS.has(format) ? 'L4' : 'L3';
  return 'L4';
}

/**
 * Scenario-family key used by mock selection. Questions with the same key are
 * variants of one family and at most one may appear in a round. The fallback
 * keeps family-less questions independent, while a `variantOf`-only question
 * still groups with its canonical question.
 */
export function questionFamilyKey(question: Pick<RawQuestion, 'id' | 'familyId' | 'variantOf'>): string {
  return question.familyId ?? question.variantOf ?? question.id;
}

/**
 * Long timed prompts (design rounds, staff scenarios, and any prompt whose
 * low-end estimate is 20+ minutes) are written/whiteboard exercises, and
 * hands-on labs are practical exercises; mock rounds do not mix them in. Short
 * design-scenario prompts (e.g. 8-10 minute production scenarios) stay eligible.
 */
export const LONG_FORM_MINUTES = 20;
export function isLongFormQuestion(question: Pick<RawQuestion, 'minutes' | 'format'>): boolean {
  return (question.minutes ?? 0) >= LONG_FORM_MINUTES || question.format === 'hands-on-lab';
}

function boolOrNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function buildTrack(rawTrack: RawTrack): StudioTrack {
  const rawLessons = rawLessonsByTrack.get(rawTrack.id) ?? [];
  const byId = new Map(rawLessons.map((lesson) => [lesson.id, lesson]));
  let order = 0;

  const modules: StudioModule[] = rawTrack.modules.map((mod, moduleIndex) => {
    const lessons: StudioLesson[] = mod.lessons.flatMap((lessonId, lessonIndex) => {
      const raw = byId.get(lessonId);
      if (!raw) return [];
      const topic = topicById.get(raw.topicId);
      const cards: StudioCard[] = (raw.cards ?? []).map((card: RawCard, index) => ({
        ...card,
        id: `${raw.id}-card-${index + 1}`,
        lessonId: raw.id,
        trackId: rawTrack.id,
        lessonTitle: raw.title,
      }));
      const questions: StudioQuestion[] = (raw.questions ?? []).map((question) => ({
        ...question,
        trackId: rawTrack.id,
        lessonId: raw.id,
        origin: 'lesson',
        collection: rawTrack.title,
      }));
      const lesson: StudioLesson = {
        ...raw,
        trackId: rawTrack.id,
        trackTitle: rawTrack.title,
        trackShortTitle: rawTrack.shortTitle,
        tone: rawTrack.tone,
        moduleId: mod.id,
        moduleTitle: mod.title,
        moduleOrder: moduleIndex,
        order: order++,
        orderInModule: lessonIndex,
        cards,
        questions,
        sourceTopic: topic ? { id: topic.id, title: topic.title, category: topic.category } : undefined,
      };
      return [lesson];
    });
    return { ...mod, order: moduleIndex, lessons };
  });

  const lessons = modules.flatMap((mod) => mod.lessons);
  const cards = lessons.flatMap((lesson) => lesson.cards);
  const authoredQuestions = lessons.flatMap((lesson) => lesson.questions);

  return {
    ...rawTrack,
    modules,
    lessons,
    cards,
    questions: authoredQuestions,
    authoredQuestions,
    minutes: lessons.reduce((sum, lesson) => sum + boolOrNumber(lesson.minutes, 8), 0),
    sourceTopics: Array.from(
      new Map(
        lessons
          .map((lesson) => lesson.sourceTopic)
          .filter((topic): topic is NonNullable<typeof topic> => Boolean(topic))
          .map((topic) => [topic.id, topic] as const)
      ).values()
    ),
  };
}

/** Tracks with enriched lessons, modules, cards and questions. */
export const TRACKS: StudioTrack[] = rawTracks
  .map(buildTrack)
  .filter((track) => track.lessons.length > 0 || rawTracks.length > 0);

export const TRACK_BY_ID = new Map(TRACKS.map((track) => [track.id, track]));

export const ALL_LESSONS: StudioLesson[] = TRACKS.flatMap((track) => track.lessons);
export const LESSON_BY_ID = new Map(ALL_LESSONS.map((lesson) => [lesson.id, lesson]));

// --- Extracted question bank -------------------------------------------------
const bankRaw: RawQuestion[] = Object.values(bankModules).flatMap((mod) => mod?.questions ?? []);
const bankQuestions: StudioQuestion[] = [];

for (const question of bankRaw) {
  const topic = question.sourceTopicId ? topicById.get(question.sourceTopicId) : undefined;
  const fallbackTrack = topic ? CATEGORY_TO_TRACK[topic.category] : undefined;
  const trackId = fallbackTrack ?? 'ai';
  if (!TRACK_BY_ID.has(trackId)) continue;
  bankQuestions.push({
    ...question,
    trackId,
    origin: 'bank',
    collection: question.section || question.source || 'Interview bank',
  });
}

export const BANK_QUESTIONS: StudioQuestion[] = bankQuestions;

for (const track of TRACKS) {
  const extra = bankQuestions.filter((question) => question.trackId === track.id);
  track.questions = [...track.questions, ...extra];
}

export const ALL_QUESTIONS: StudioQuestion[] = TRACKS.flatMap((track) => track.questions);
export const ALL_CARDS: StudioCard[] = TRACKS.flatMap((track) => track.cards);
export const QUESTION_BY_ID = new Map(ALL_QUESTIONS.map((question) => [question.id, question]));
export const CARD_BY_ID = new Map(ALL_CARDS.map((card) => [card.id, card]));

export const FIRST_LESSON: StudioLesson | undefined = ALL_LESSONS[0];

/** Lessons that deepen a reference topic, used to cross-link the Library and Reference reader. */
export const LESSONS_BY_TOPIC = new Map<string, StudioLesson[]>();
for (const lesson of ALL_LESSONS) {
  const list = LESSONS_BY_TOPIC.get(lesson.topicId) ?? [];
  list.push(lesson);
  LESSONS_BY_TOPIC.set(lesson.topicId, list);
}

export const getTrackById = (trackId: string | undefined | null): StudioTrack | undefined =>
  trackId ? TRACK_BY_ID.get(trackId) : undefined;

export const getLessonById = (lessonId: string | undefined | null): StudioLesson | undefined =>
  lessonId ? LESSON_BY_ID.get(lessonId) : undefined;

export const getQuestionById = (questionId: string | undefined | null): StudioQuestion | undefined =>
  questionId ? QUESTION_BY_ID.get(questionId) : undefined;

export const getCardById = (cardId: string | undefined | null): StudioCard | undefined =>
  cardId ? CARD_BY_ID.get(cardId) : undefined;

export const getTopicById = (topicId: string | undefined | null) =>
  topicId ? topicById.get(topicId) : undefined;

export const getLessonsForTopic = (topicId: string): StudioLesson[] => LESSONS_BY_TOPIC.get(topicId) ?? [];

/**
 * Resolve a markdown link target (e.g. "arrays.md", "ai-rag.md#section" or
 * "scripts/sources/ai-interview-questions.md") to a reference topic id. Used by
 * the full-notes archive so `.md` cross-links keep working inside the shell.
 */
export function findTopicByMarkdownPath(path: string): string | undefined {
  const target = path.split('#')[0].split('?')[0];
  const filename = target.split('/').pop() ?? target;
  if (!filename.endsWith('.md')) return undefined;
  const found = TOPICS.find((topic) => topic.path.split('/').pop() === filename);
  return found?.id;
}

/** Question-bank entries that cite a reference topic via `sourceTopicId`, in source order. */
export const BANK_QUESTIONS_BY_TOPIC = new Map<string, StudioQuestion[]>();
for (const question of BANK_QUESTIONS) {
  if (!question.sourceTopicId) continue;
  const list = BANK_QUESTIONS_BY_TOPIC.get(question.sourceTopicId) ?? [];
  list.push(question);
  BANK_QUESTIONS_BY_TOPIC.set(question.sourceTopicId, list);
}

export const getBankQuestionsForTopic = (topicId: string): StudioQuestion[] =>
  BANK_QUESTIONS_BY_TOPIC.get(topicId) ?? [];

/**
 * Hybrid shelf classification. A topic is studio-backed when it has guided
 * lessons or bank questions; every other catalog topic is archive-only and is
 * served from its original full-notes markdown (see `fetchTopicContent`).
 */
export const isStudioTopic = (topicId: string): boolean =>
  getLessonsForTopic(topicId).length > 0 || getBankQuestionsForTopic(topicId).length > 0;

/** The 21 studio-backed reference topics (lesson-backed ∪ bank-backed). */
export const STUDIO_TOPIC_IDS: Set<string> = new Set(
  TOPICS.filter((topic) => isStudioTopic(topic.id)).map((topic) => topic.id)
);

/** The 104 archive-only topics that only have their original full notes. */
export const ARCHIVE_TOPIC_IDS: Set<string> = new Set(
  TOPICS.filter((topic) => !isStudioTopic(topic.id)).map((topic) => topic.id)
);

/** Next lesson in the track's linear reading order, wrapping around to the first. */
export function getNextLesson(lesson: StudioLesson): StudioLesson | undefined {
  const track = TRACK_BY_ID.get(lesson.trackId);
  if (!track || track.lessons.length === 0) return undefined;
  const index = track.lessons.findIndex((candidate) => candidate.id === lesson.id);
  if (index === -1) return track.lessons[0];
  return track.lessons[(index + 1) % track.lessons.length];
}

export function getModuleForLesson(lesson: StudioLesson): StudioModule | undefined {
  return TRACK_BY_ID.get(lesson.trackId)?.modules.find((mod) => mod.id === lesson.moduleId);
}
