import { TOPICS } from '../data/topics';
import type { Category, Topic } from '../types';
import {
  QUESTION_DOMAIN_LABELS,
  QUESTION_FORMAT_LABELS,
  QUESTION_LEVEL_LABELS,
  QUESTION_ROLE_LABELS,
  TRACKS,
  getBankQuestionsForTopic,
  getLessonsForTopic,
  getTrackById,
  questionRubricLevel,
} from './content';
import type { StudioLesson, StudioQuestion, StudioTrack, Tone } from './types';

/**
 * Adapter between the structured studio content and the reference reader.
 *
 * A reference entry is never a separate corpus: it is a view over the lessons
 * that name the topic (`lesson.topicId`) plus the question-bank entries that
 * cite it (`question.sourceTopicId`), in the order the studio already uses.
 */

/** Well-known anchor ids used by the reference reader and its TOC. */
export const REFERENCE_ANCHORS = {
  top: 'reference-top',
  guided: 'reference-guided',
  bank: 'reference-bank',
} as const;

export type ReferenceTocKind =
  | 'overview'
  | 'guided'
  | 'lesson'
  | 'section'
  | 'lens'
  | 'checks'
  | 'cards'
  | 'questions'
  | 'bank'
  | 'bank-section';

export type ReferenceTocLevel = 0 | 1 | 2;

export interface ReferenceTocEntry {
  /** DOM id of the heading the entry scrolls to. */
  id: string;
  label: string;
  kind: ReferenceTocKind;
  /** 0 = topic-level, 1 = lesson / bank section, 2 = block inside a lesson. */
  level: ReferenceTocLevel;
  lessonId?: string;
}

export interface ReferenceLessonEntry {
  lesson: StudioLesson;
  track?: StudioTrack;
  /** Anchor id of the lesson's h2. */
  anchor: string;
  /** The authored question the lesson's interview lens is built around. */
  lensQuestion?: StudioQuestion;
  /** Anchor id per teaching section, in lesson order. */
  sectionAnchors: string[];
  lensAnchor: string;
  checksAnchor: string;
  cardsAnchor: string;
  questionsAnchor: string;
}

export interface ReferenceBankQuestion {
  question: StudioQuestion;
  /** 1-based position across all bank questions in this topic (source order). */
  number: number;
}

export interface ReferenceBankSection {
  /** Anchor id of the section's h3. */
  anchor: string;
  title: string;
  questions: ReferenceBankQuestion[];
}

export interface ReferenceBank {
  total: number;
  sections: ReferenceBankSection[];
}

export interface ReferenceStats {
  lessons: number;
  sections: number;
  checks: number;
  cards: number;
  authoredQuestions: number;
  bankQuestions: number;
}

export interface ReferenceView {
  topic: Topic;
  /** Tone used for the reference chrome when the topic has no lesson to borrow from. */
  tone: Tone;
  lessons: ReferenceLessonEntry[];
  bank: ReferenceBank;
  toc: ReferenceTocEntry[];
  stats: ReferenceStats;
}

const CATEGORY_TONE: Record<Category, Tone> = {
  Basics: 'gold',
  DSA: 'orange',
  LLD: 'gold',
  Frontend: 'rose',
  HLD: 'blue',
  AI: 'violet',
  Career: 'gold',
};

/** URL-safe slug for an anchor id. Never returns an empty string. */
export function slugifyAnchor(value: string): string {
  const slug = value
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'section';
}

/** Difficulty label for a question: prefers explicit extras, then the level. */
export function questionDifficultyLabel(question: StudioQuestion): string {
  if (question.difficultyLabel && question.difficultyLabel.trim()) return question.difficultyLabel.trim();
  if (typeof question.difficulty === 'string' && question.difficulty.trim()) return question.difficulty.trim();
  return 'Core';
}

/** Format pill label for a question, e.g. "Trace & debug" or "Design". */
export function questionFormatLabel(question: StudioQuestion): string {
  return question.format ? QUESTION_FORMAT_LABELS[question.format] ?? question.format : '';
}

/** Short rubric pill, e.g. "L2", plus its long label for tooltips. */
export function questionLevelLabel(question: StudioQuestion): string {
  return questionRubricLevel(question);
}

/** Human-readable rubric level, e.g. "L2 · Implement & diagnose". */
export function questionLevelTitle(question: StudioQuestion): string {
  const level = questionRubricLevel(question);
  return `${level} · ${QUESTION_LEVEL_LABELS[level]}`;
}

/** Domain and role labels for metadata displays; empty when absent. */
export function questionDomainLabel(question: StudioQuestion): string {
  return question.domain ? QUESTION_DOMAIN_LABELS[question.domain] ?? question.domain : '';
}

export function questionRoleLabels(question: StudioQuestion): string[] {
  return (question.roles ?? []).map((role) => QUESTION_ROLE_LABELS[role] ?? role);
}

/** Minutes label for a question, e.g. "5–7 min" for bank questions or "6 min" for authored ones. */
export function questionMinutesLabel(question: StudioQuestion): string {
  if (question.minutesLabel && question.minutesLabel.trim()) return question.minutesLabel.trim();
  if (typeof question.minutes === 'number' && Number.isFinite(question.minutes) && question.minutes > 0) {
    return `${question.minutes} min`;
  }
  return '';
}

/** Time-to-answer label used in the interview-lens header. */
export function questionAnswerTimeLabel(question: StudioQuestion): string {
  if (question.minutesLabel && question.minutesLabel.trim()) return question.minutesLabel.trim();
  if (typeof question.minutes === 'number' && Number.isFinite(question.minutes) && question.minutes > 0) {
    return `${question.minutes} min answer`;
  }
  return 'Timed answer';
}

/** Title a bank question is grouped under. Falls back through source / collection. */
export function bankSectionTitle(question: StudioQuestion): string {
  const section = question.section?.trim();
  if (section) return section;
  const source = question.source?.trim();
  if (source) return source;
  const collection = question.collection?.trim();
  if (collection) return collection;
  return 'Interview bank';
}

/** Group bank questions by section, preserving first-seen (source) order. */
export function buildBankQuestions(questions: StudioQuestion[]): ReferenceBank {
  const sections: ReferenceBankSection[] = [];
  const byTitle = new Map<string, ReferenceBankSection>();
  let number = 0;

  for (const question of questions) {
    number += 1;
    const title = bankSectionTitle(question);
    let section = byTitle.get(title);
    if (!section) {
      const base = `reference-bank-section-${slugifyAnchor(title)}`;
      let anchor = base;
      let suffix = 2;
      while (sections.some((candidate) => candidate.anchor === anchor)) {
        anchor = `${base}-${suffix}`;
        suffix += 1;
      }
      section = { anchor, title, questions: [] };
      byTitle.set(title, section);
      sections.push(section);
    }
    section.questions.push({ question, number });
  }

  return { total: questions.length, sections };
}

/**
 * Build the "On this page" outline from the resolved reference view.
 * Topic-level entries (Overview, Guided lessons, Question bank) are level 0,
 * lesson entries and bank sections are level 1, and blocks inside a lesson are
 * level 2.
 */
export function buildReferenceToc(lessons: ReferenceLessonEntry[], bank: ReferenceBank): ReferenceTocEntry[] {
  const toc: ReferenceTocEntry[] = [{ id: REFERENCE_ANCHORS.top, label: 'Overview', kind: 'overview', level: 0 }];

  if (lessons.length > 0) {
    toc.push({ id: REFERENCE_ANCHORS.guided, label: 'Guided lessons', kind: 'guided', level: 0 });
  }

  for (const entry of lessons) {
    const { lesson } = entry;
    toc.push({ id: entry.anchor, label: lesson.title, kind: 'lesson', level: 1, lessonId: lesson.id });
    lesson.sections.forEach((section, index) => {
      toc.push({
        id: entry.sectionAnchors[index],
        label: section.title,
        kind: 'section',
        level: 2,
        lessonId: lesson.id,
      });
    });
    if (entry.lensQuestion) {
      toc.push({ id: entry.lensAnchor, label: 'The interview lens', kind: 'lens', level: 2, lessonId: lesson.id });
    }
    if (lesson.check.length > 0) {
      toc.push({ id: entry.checksAnchor, label: 'Retrieval checks', kind: 'checks', level: 2, lessonId: lesson.id });
    }
    if (lesson.cards.length > 0) {
      toc.push({ id: entry.cardsAnchor, label: 'Recall cards', kind: 'cards', level: 2, lessonId: lesson.id });
    }
    if (lesson.questions.length > 0) {
      toc.push({ id: entry.questionsAnchor, label: 'Interview questions', kind: 'questions', level: 2, lessonId: lesson.id });
    }
  }

  if (bank.total > 0) {
    toc.push({ id: REFERENCE_ANCHORS.bank, label: 'Question bank', kind: 'bank', level: 0 });
    for (const section of bank.sections) {
      toc.push({ id: section.anchor, label: section.title, kind: 'bank-section', level: 1 });
    }
  }

  return toc;
}

/**
 * Resolve a reference topic from the catalog + studio content.
 * Returns null for an unknown topic or a topic with no backing content, so the
 * page can render its not-found state.
 */
export function resolveReference(topicId: string): ReferenceView | null {
  const topic = TOPICS.find((candidate) => candidate.id === topicId);
  if (!topic) return null;

  const rawLessons = getLessonsForTopic(topic.id);
  const rawBank = getBankQuestionsForTopic(topic.id);
  if (rawLessons.length === 0 && rawBank.length === 0) return null;

  const lessons: ReferenceLessonEntry[] = rawLessons.map((lesson) => {
    const lensQuestion = lesson.questions.find((question) => question.id === lesson.lens.questionId) ?? lesson.questions[0];
    return {
      lesson,
      track: getTrackById(lesson.trackId),
      anchor: `reference-lesson-${lesson.id}`,
      lensQuestion,
      sectionAnchors: lesson.sections.map((_, index) => `reference-section-${lesson.id}-${index + 1}`),
      lensAnchor: `reference-lens-${lesson.id}`,
      checksAnchor: `reference-checks-${lesson.id}`,
      cardsAnchor: `reference-cards-${lesson.id}`,
      questionsAnchor: `reference-questions-${lesson.id}`,
    };
  });

  const bank = buildBankQuestions(rawBank);
  const toc = buildReferenceToc(lessons, bank);

  const stats: ReferenceStats = {
    lessons: lessons.length,
    sections: rawLessons.reduce((total, lesson) => total + lesson.sections.length, 0),
    checks: rawLessons.reduce((total, lesson) => total + lesson.check.length, 0),
    cards: rawLessons.reduce((total, lesson) => total + lesson.cards.length, 0),
    authoredQuestions: rawLessons.reduce((total, lesson) => total + lesson.questions.length, 0),
    bankQuestions: rawBank.length,
  };

  const firstTone = lessons.find((entry) => entry.lesson.tone)?.lesson.tone ?? CATEGORY_TONE[topic.category];

  return { topic, tone: firstTone, lessons, bank, toc, stats };
}

/** Catalog order of all reference topics (used by the footer). */
export function listReferenceTopics(): readonly Topic[] {
  return TOPICS;
}

/** Guided tracks in track order (used by the footer). */
export function listGuidedTracks(): readonly StudioTrack[] {
  return TRACKS;
}
