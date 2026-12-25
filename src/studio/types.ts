/** Shared types for the Signal learning studio. */

export type Tone = 'orange' | 'gold' | 'blue' | 'violet' | 'rose';
export type Level = 'Core' | 'Senior' | 'Staff';

/** Shared question taxonomy (RP-02); keep in step with scripts/extract-questions.mjs. */
export type QuestionDomain =
  | 'ml-data-stats'
  | 'dl-llm-foundations'
  | 'prompting-tools'
  | 'retrieval-rag'
  | 'agents-harness'
  | 'evaluation-experiments'
  | 'production-security-cost'
  | 'ml-ai-system-design'
  | 'inference'
  | 'behavioral-leadership';

export type QuestionFormat =
  | 'explain'
  | 'derive'
  | 'code'
  | 'trace-debug'
  | 'incident'
  | 'design'
  | 'hands-on-lab'
  | 'project-deep-dive'
  | 'behavioral';

/** Shared L1-L4 rubric: L1 Explain, L2 Implement/Diagnose, L3 Independently Own, L4 Lead Across Teams. */
export type QuestionRubricLevel = 'L1' | 'L2' | 'L3' | 'L4';

export type QuestionRole =
  | 'ml-engineer'
  | 'ai-engineer'
  | 'applied-scientist'
  | 'fullstack-ai'
  | 'inference-platform'
  | 'leadership'
  | 'research';

export interface ChainVisual {
  kind: 'chain';
  title: string;
  steps: string[];
  caption?: string;
}

export interface StepsVisual {
  kind: 'steps';
  title: string;
  items: { label: string; text: string }[];
}

export interface CompareVisual {
  kind: 'compare';
  title: string;
  left: { label: string; items: string[] };
  right: { label: string; items: string[] };
  caption?: string;
}

export interface FormulaVisual {
  kind: 'formula';
  title: string;
  expression: string;
  caption: string;
  legend?: { symbol: string; meaning: string }[];
}

export interface CodeVisual {
  kind: 'code';
  title: string;
  language: string;
  code: string;
  caption?: string;
}

export type Visual = ChainVisual | StepsVisual | CompareVisual | FormulaVisual | CodeVisual;

export interface Callout {
  kind: 'signal' | 'trap' | 'tip';
  title: string;
  text: string;
}

export interface LessonSection {
  kicker?: string;
  title: string;
  body: string[];
  bullets?: string[];
  callout?: Callout;
  visual?: Visual;
}

export interface LessonLens {
  questionId: string;
  why: string;
  listenFor: string[];
  skeleton: string[];
  trap: string;
}

export interface CheckQuestion {
  prompt: string;
  options: string[];
  answer: number;
  explanation: string;
}

export interface RawCard {
  front: string;
  back: string;
}

export interface RawQuestion {
  id: string;
  title?: string;
  prompt: string;
  tags: string[];
  difficulty?: Level | string;
  difficultyLabel?: string;
  minutes?: number;
  minutesLabel?: string;
  /** RP-02 taxonomy: derived by the extractor for bank questions, optional on authored ones. */
  domain?: QuestionDomain;
  format?: QuestionFormat;
  level?: QuestionRubricLevel;
  roles?: QuestionRole[];
  /** Scenario-family metadata: at most one variant per family may appear in a mock. */
  familyId?: string;
  variantOf?: string;
  hints?: string[];
  answer: string;
  deeper?: string[];
  followUps?: string[];
  redFlags?: string[];
  source?: string;
  sourceTopicId?: string;
  section?: string;
  relatedReading?: string[];
}

export interface RawLesson {
  id: string;
  topicId: string;
  title: string;
  kicker?: string;
  promise: string;
  minutes: number;
  level: Level;
  mentalModel: string;
  sections: LessonSection[];
  lens: LessonLens;
  check: CheckQuestion[];
  cards: RawCard[];
  questions: RawQuestion[];
}

export interface RawModule {
  id: string;
  title: string;
  summary: string;
  lessons: string[];
}

export interface RawTrack {
  id: string;
  order: number;
  title: string;
  shortTitle: string;
  tagline: string;
  description: string;
  outcome: string;
  tone: Tone;
  icon: string;
  modules: RawModule[];
}

/* ------------------------------------------------------------------ */
/* Runtime records (raw content enriched with ownership + ordering)    */
/* ------------------------------------------------------------------ */

export interface StudioQuestion extends RawQuestion {
  trackId: string;
  lessonId?: string;
  origin: 'lesson' | 'bank';
  /** Display label for where the question lives. */
  collection: string;
}

export interface StudioCard extends RawCard {
  id: string;
  lessonId: string;
  trackId: string;
  lessonTitle: string;
}

export interface StudioLesson extends RawLesson {
  trackId: string;
  trackTitle: string;
  trackShortTitle: string;
  tone: Tone;
  moduleId: string;
  moduleTitle: string;
  moduleOrder: number;
  order: number;
  orderInModule: number;
  cards: StudioCard[];
  questions: StudioQuestion[];
  sourceTopic?: { id: string; title: string; category: string };
}

export interface StudioModule extends Omit<RawModule, 'lessons'> {
  order: number;
  lessons: StudioLesson[];
}

export interface StudioTrack extends Omit<RawTrack, 'modules'> {
  modules: StudioModule[];
  lessons: StudioLesson[];
  cards: StudioCard[];
  questions: StudioQuestion[];
  authoredQuestions: StudioQuestion[];
  minutes: number;
  sourceTopics: { id: string; title: string; category: string }[];
}

/* ------------------------------------------------------------------ */
/* Learner progress                                                    */
/* ------------------------------------------------------------------ */

export type CardRating = 'again' | 'hard' | 'good' | 'easy';
export type AnswerRating = 'again' | 'almost' | 'nailed';
export type MockMode = 'quick' | 'standard' | 'deep';

export interface CardState {
  ease: number;
  intervalDays: number;
  dueAt: number;
  reps: number;
  lapses: number;
  lastRating: CardRating;
  lastReviewedAt: number;
}

export interface QuestionAttempt {
  attempts: number;
  lastRating: AnswerRating;
  bestRating: AnswerRating;
  lastAt: number;
}

export interface MockItem {
  questionId: string;
  rating: AnswerRating;
  seconds: number;
  note?: string;
}

export interface MockSession {
  id: string;
  trackId: string;
  mode: MockMode;
  startedAt: number;
  completedAt: number;
  items: MockItem[];
  score: number;
}

export interface ActivityDay {
  lessons: number;
  cards: number;
  questions: number;
  mocks: number;
}

export interface ProgressData {
  version: 1;
  activeTrackId: string | null;
  lastLessonId: string | null;
  startedLessons: Record<string, number>;
  completedLessons: Record<string, number>;
  cardStates: Record<string, CardState>;
  questionAttempts: Record<string, QuestionAttempt>;
  mockSessions: MockSession[];
  activity: Record<string, ActivityDay>;
  /** Cards answered correctly during the current local day. */
  reviewedToday: Record<string, CardRating>;
}
