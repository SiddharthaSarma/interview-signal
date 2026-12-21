import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  ALL_CARDS,
  ALL_LESSONS,
  ALL_QUESTIONS,
  CARD_BY_ID,
  FIRST_LESSON,
  QUESTION_BY_ID,
  TRACKS,
  TRACK_BY_ID,
  getNextLesson,
  getTrackById,
} from './content';
import type {
  ActivityDay,
  AnswerRating,
  CardRating,
  CardState,
  MockItem,
  MockMode,
  MockSession,
  ProgressData,
  QuestionAttempt,
  StudioLesson,
  StudioQuestion,
  StudioTheme,
  StudioTrack,
} from './types';

export const STORAGE_KEY = 'signal:progress:v1';
export const THEME_KEY = 'signal:theme';
export const DAY_MS = 24 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;
const emptyActivity = (): ActivityDay => ({ lessons: 0, cards: 0, questions: 0, mocks: 0 });

export function dayKey(ts: number = Date.now()): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function freshState(): ProgressData {
  return {
    version: 1,
    activeTrackId: null,
    lastLessonId: null,
    startedLessons: {},
    completedLessons: {},
    cardStates: {},
    questionAttempts: {},
    mockSessions: [],
    activity: {},
    reviewedToday: {},
  };
}

function loadState(): ProgressData {
  if (typeof window === 'undefined') return freshState();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return freshState();
    const parsed = JSON.parse(raw) as Partial<ProgressData> | null;
    if (!parsed || typeof parsed !== 'object' || parsed.version !== 1) return freshState();
    return {
      ...freshState(),
      ...parsed,
      startedLessons: parsed.startedLessons ?? {},
      completedLessons: parsed.completedLessons ?? {},
      cardStates: parsed.cardStates ?? {},
      questionAttempts: parsed.questionAttempts ?? {},
      mockSessions: Array.isArray(parsed.mockSessions) ? parsed.mockSessions : [],
      activity: parsed.activity ?? {},
      reviewedToday: parsed.reviewedToday ?? {},
    };
  } catch {
    return freshState();
  }
}

function loadTheme(): StudioTheme {
  try {
    const saved = window.localStorage.getItem(THEME_KEY);
    return saved === 'night' ? 'night' : 'day';
  } catch {
    return 'day';
  }
}

function bumpActivity(state: ProgressData, patch: Partial<ActivityDay>): ProgressData {
  const key = dayKey();
  const prev = state.activity[key] ?? emptyActivity();
  return {
    ...state,
    activity: {
      ...state.activity,
      [key]: {
        lessons: prev.lessons + (patch.lessons ?? 0),
        cards: prev.cards + (patch.cards ?? 0),
        questions: prev.questions + (patch.questions ?? 0),
        mocks: prev.mocks + (patch.mocks ?? 0),
      },
    },
  };
}

const RATING_SCORE: Record<AnswerRating, number> = { again: 0.1, almost: 0.5, nailed: 1 };
const RATING_RANK: Record<AnswerRating, number> = { again: 0, almost: 1, nailed: 2 };

function higherRating(a: AnswerRating, b: AnswerRating): AnswerRating {
  return RATING_RANK[a] >= RATING_RANK[b] ? a : b;
}

/** Compute the next review interval for a recall card (a compact SM-2 variant). */
export function scheduleCard(prev: CardState | undefined, rating: CardRating, now: number): CardState {
  const base: CardState = prev ?? {
    ease: 2.5,
    intervalDays: 0,
    dueAt: now,
    reps: 0,
    lapses: 0,
    lastRating: 'again',
    lastReviewedAt: 0,
  };
  let ease = base.ease;
  let intervalDays = base.intervalDays;
  let dueAt = now;
  let reps = base.reps;
  let lapses = base.lapses;

  if (rating === 'again') {
    ease = Math.max(1.3, ease - 0.2);
    intervalDays = 10 / (24 * 60); // ten minutes
    dueAt = now + 10 * MINUTE_MS;
    reps = 0;
    lapses += 1;
  } else if (rating === 'hard') {
    ease = Math.max(1.3, ease - 0.15);
    intervalDays = reps === 0 ? 0.5 : Math.max(0.5, Math.round(intervalDays * 1.2 * 2) / 2);
    dueAt = now + intervalDays * DAY_MS;
    reps += 1;
  } else if (rating === 'good') {
    intervalDays = reps === 0 ? 1 : Math.max(1, Math.round(intervalDays * ease));
    dueAt = now + intervalDays * DAY_MS;
    reps += 1;
  } else {
    ease = Math.min(3.2, ease + 0.15);
    intervalDays = reps === 0 ? 4 : Math.max(4, Math.round(intervalDays * ease * 1.3));
    dueAt = now + intervalDays * DAY_MS;
    reps += 1;
  }

  return {
    ease: Math.round(ease * 100) / 100,
    intervalDays,
    dueAt,
    reps,
    lapses,
    lastRating: rating,
    lastReviewedAt: now,
  };
}

export interface RateCardResult {
  dueAt: number;
  intervalDays: number;
}

interface ProgressContextValue {
  state: ProgressData;
  theme: StudioTheme;
  setTheme: (theme: StudioTheme) => void;
  toggleTheme: () => void;
  startLesson: (lessonId: string, trackId: string) => void;
  completeLesson: (lessonId: string, trackId: string) => void;
  rateCard: (cardId: string, rating: CardRating) => void;
  rateQuestion: (questionId: string, rating: AnswerRating) => void;
  recordMock: (input: { trackId: string; mode: MockMode; startedAt: number; completedAt: number; items: MockItem[]; score: number }) => void;
  setActiveTrack: (trackId: string | null) => void;
  resetProgress: () => void;
}

const ProgressContext = createContext<ProgressContextValue | null>(null);

export const ProgressProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<ProgressData>(loadState);
  const [theme, setThemeState] = useState<StudioTheme>(loadTheme);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Storage unavailable (private mode/quota): progress simply lasts for this tab.
    }
  }, [state]);

  useEffect(() => {
    document.documentElement.setAttribute('data-mode', theme);
    try {
      window.localStorage.setItem(THEME_KEY, theme);
    } catch {
      // Ignore storage failures for theme preference.
    }
    return () => {
      document.documentElement.removeAttribute('data-mode');
    };
  }, [theme]);

  const setTheme = useCallback((next: StudioTheme) => setThemeState(next), []);
  const toggleTheme = useCallback(() => setThemeState((prev) => (prev === 'day' ? 'night' : 'day')), []);

  const startLesson = useCallback((lessonId: string, trackId: string) => {
    setState((prev) => ({
      ...prev,
      activeTrackId: trackId,
      lastLessonId: lessonId,
      startedLessons: prev.startedLessons[lessonId] ? prev.startedLessons : { ...prev.startedLessons, [lessonId]: Date.now() },
    }));
  }, []);

  const completeLesson = useCallback((lessonId: string, trackId: string) => {
    setState((prev) => {
      if (prev.completedLessons[lessonId]) {
        return { ...prev, activeTrackId: trackId, lastLessonId: lessonId };
      }
      const next = bumpActivity(
        {
          ...prev,
          activeTrackId: trackId,
          lastLessonId: lessonId,
          startedLessons: prev.startedLessons[lessonId] ? prev.startedLessons : { ...prev.startedLessons, [lessonId]: Date.now() },
          completedLessons: { ...prev.completedLessons, [lessonId]: Date.now() },
        },
        { lessons: 1 }
      );
      return next;
    });
  }, []);

  const rateCard = useCallback((cardId: string, rating: CardRating) => {
    const card = CARD_BY_ID.get(cardId);
    if (!card) return;
    const now = Date.now();
    setState((prev) => {
      const nextCard = scheduleCard(prev.cardStates[cardId], rating, now);
      return bumpActivity(
        {
          ...prev,
          activeTrackId: card.trackId,
          cardStates: { ...prev.cardStates, [cardId]: nextCard },
          reviewedToday: { ...prev.reviewedToday, [cardId]: rating },
        },
        { cards: 1 }
      );
    });
  }, []);

  const rateQuestion = useCallback((questionId: string, rating: AnswerRating) => {
    const question = QUESTION_BY_ID.get(questionId);
    if (!question) return;
    setState((prev) => {
      const now = Date.now();
      const prevAttempt = prev.questionAttempts[questionId];
      const attempt: QuestionAttempt = {
        attempts: (prevAttempt?.attempts ?? 0) + 1,
        lastRating: rating,
        bestRating: prevAttempt ? higherRating(prevAttempt.bestRating, rating) : rating,
        lastAt: now,
      };
      return bumpActivity(
        {
          ...prev,
          activeTrackId: question.trackId,
          questionAttempts: { ...prev.questionAttempts, [questionId]: attempt },
        },
        { questions: 1 }
      );
    });
  }, []);

  const recordMock = useCallback(
    (input: { trackId: string; mode: MockMode; startedAt: number; completedAt: number; items: MockItem[]; score: number }) => {
      setState((prev) => {
        const session: MockSession = {
          ...input,
          id: `mock-${input.completedAt}-${Math.floor(Math.random() * 10000)}`,
        };
        const nextAttempts: Record<string, QuestionAttempt> = { ...prev.questionAttempts };
        for (const item of input.items) {
          if (!QUESTION_BY_ID.has(item.questionId)) continue;
          const prevAttempt = nextAttempts[item.questionId];
          nextAttempts[item.questionId] = {
            attempts: (prevAttempt?.attempts ?? 0) + 1,
            lastRating: item.rating,
            bestRating: prevAttempt ? higherRating(prevAttempt.bestRating, item.rating) : item.rating,
            lastAt: input.completedAt,
          };
        }
        return bumpActivity(
          {
            ...prev,
            activeTrackId: input.trackId,
            questionAttempts: nextAttempts,
            mockSessions: [session, ...prev.mockSessions],
          },
          { mocks: 1 }
        );
      });
    },
    []
  );

  const setActiveTrack = useCallback((trackId: string | null) => {
    setState((prev) => ({ ...prev, activeTrackId: trackId }));
  }, []);

  const resetProgress = useCallback(() => {
    setState(freshState());
  }, []);

  const value = useMemo<ProgressContextValue>(
    () => ({
      state,
      theme,
      setTheme,
      toggleTheme,
      startLesson,
      completeLesson,
      rateCard,
      rateQuestion,
      recordMock,
      setActiveTrack,
      resetProgress,
    }),
    [state, theme, setTheme, toggleTheme, startLesson, completeLesson, rateCard, rateQuestion, recordMock, setActiveTrack, resetProgress]
  );

  return <ProgressContext.Provider value={value}>{children}</ProgressContext.Provider>;
};

export function useProgress(): ProgressContextValue {
  const ctx = useContext(ProgressContext);
  if (!ctx) throw new Error('useProgress must be used inside ProgressProvider');
  return ctx;
}

/* ------------------------------------------------------------------ */
/* Selectors — pure functions over progress state                      */
/* ------------------------------------------------------------------ */

export interface TrackReadiness {
  readiness: number;
  learn: number;
  recall: number;
  interview: number;
  completedLessons: number;
  totalLessons: number;
  masteredCards: number;
  totalCards: number;
  reviewedCards: number;
  practicedQuestions: number;
  attemptedQuestions: number;
  totalQuestions: number;
  targetQuestions: number;
  credits: number;
}

export function getTrackReadiness(track: StudioTrack, state: ProgressData): TrackReadiness {
  const totalLessons = track.lessons.length;
  const completedLessons = track.lessons.filter((lesson) => Boolean(state.completedLessons[lesson.id])).length;
  const totalCards = track.cards.length;
  const masteredCards = track.cards.filter((card) => {
    const s = state.cardStates[card.id];
    return s && (s.lastRating === 'good' || s.lastRating === 'easy');
  }).length;
  const reviewedCards = track.cards.filter((card) => Boolean(state.cardStates[card.id])).length;

  // Readiness for the interview pillar is measured against the core authored question set.
  // Practice from the extracted bank counts too, so extra drilling can only help.
  const targetQuestions = Math.max(1, track.authoredQuestions.length);
  let credits = 0;
  let attemptedQuestions = 0;
  let practicedQuestions = 0;
  for (const question of track.questions) {
    const attempt = state.questionAttempts[question.id];
    if (!attempt) continue;
    attemptedQuestions += 1;
    practicedQuestions += 1;
    credits += RATING_SCORE[attempt.bestRating];
  }
  credits = Math.min(targetQuestions, credits);

  const learn = totalLessons ? completedLessons / totalLessons : 0;
  const recall = totalCards ? masteredCards / totalCards : 0;
  const interview = Math.min(1, credits / targetQuestions);
  const readiness = Math.round((learn * 0.35 + recall * 0.25 + interview * 0.4) * 100);

  return {
    readiness,
    learn,
    recall,
    interview,
    completedLessons,
    totalLessons,
    masteredCards,
    totalCards,
    reviewedCards,
    practicedQuestions,
    attemptedQuestions,
    totalQuestions: track.questions.length,
    targetQuestions,
    credits,
  };
}

export function getOverallReadiness(state: ProgressData): number {
  // Average only the tracks the learner has actually put work into. Someone
  // preparing for a DSA loop should not see their readiness diluted by four
  // disciplines they never intend to interview in.
  const activeTracks = TRACKS.filter((track) => {
    if (track.lessons.length === 0) return false;
    if (track.lessons.some((lesson) => Boolean(state.startedLessons[lesson.id]))) return true;
    if (track.cards.some((card) => Boolean(state.cardStates[card.id]))) return true;
    if (track.questions.some((question) => Boolean(state.questionAttempts[question.id]))) return true;
    if (state.mockSessions.some((session) => session.trackId === track.id)) return true;
    return false;
  });
  if (activeTracks.length === 0) return 0;
  const sum = activeTracks.reduce((acc, track) => acc + getTrackReadiness(track, state).readiness, 0);
  return Math.round(sum / activeTracks.length);
}

export function isCardDue(cardId: string, state: ProgressData, now: number = Date.now()): boolean {
  const s = state.cardStates[cardId];
  return !s || s.dueAt <= now;
}

export function getDueCards(state: ProgressData, now: number = Date.now()) {
  return ALL_CARDS.filter((card) => isCardDue(card.id, state, now));
}

export function getDueCardsForTrack(trackId: string, state: ProgressData, now: number = Date.now()) {
  const track = TRACK_BY_ID.get(trackId);
  if (!track) return [];
  return track.cards.filter((card) => isCardDue(card.id, state, now));
}

export function getStreak(state: ProgressData, now: number = Date.now()): number {
  let cursor = new Date(now);
  cursor.setHours(12, 0, 0, 0);
  let streak = 0;
  const today = dayKey(now);
  const hasToday = (state.activity[today]?.lessons ?? 0) + (state.activity[today]?.cards ?? 0) + (state.activity[today]?.questions ?? 0) + (state.activity[today]?.mocks ?? 0) > 0;
  if (!hasToday) cursor = new Date(cursor.getTime() - DAY_MS);
  for (let i = 0; i < 3660; i++) {
    const day = state.activity[dayKey(cursor.getTime())];
    const total = day ? day.lessons + day.cards + day.questions + day.mocks : 0;
    if (total > 0) {
      streak += 1;
      cursor = new Date(cursor.getTime() - DAY_MS);
    } else {
      break;
    }
  }
  return streak;
}

export function getTodayActivity(state: ProgressData, now: number = Date.now()): ActivityDay {
  return state.activity[dayKey(now)] ?? emptyActivity();
}

/** The lesson to show in "Continue": resume an unfinished lesson, else move to the next one. */
export function getResumeLesson(state: ProgressData): StudioLesson | undefined {
  if (state.lastLessonId) {
    const last = ALL_LESSONS.find((lesson) => lesson.id === state.lastLessonId);
    if (last) {
      if (!state.completedLessons[last.id]) return last;
      const next = getNextLesson(last);
      if (next) return next;
    }
  }
  if (state.activeTrackId) {
    const track = TRACK_BY_ID.get(state.activeTrackId);
    if (track?.lessons.length) {
      return track.lessons.find((lesson) => !state.completedLessons[lesson.id]) ?? track.lessons[0];
    }
  }
  return ALL_LESSONS.find((lesson) => !state.completedLessons[lesson.id]) ?? FIRST_LESSON;
}

export function getRecentMock(state: ProgressData): MockSession | undefined {
  return state.mockSessions[0];
}

export function getQuestionAttemptScore(state: ProgressData, questionId: string): number | null {
  const attempt = state.questionAttempts[questionId];
  return attempt ? RATING_SCORE[attempt.bestRating] : null;
}

export function getMasteryLabel(readiness: number): string {
  if (readiness >= 85) return 'Interview ready';
  if (readiness >= 60) return 'Building evidence';
  if (readiness >= 30) return 'Warming up';
  if (readiness > 0) return 'Just started';
  return 'Not started';
}

export function getQuestionPoolForTrack(
  trackId: string,
  options: { includeBank?: boolean; lessonId?: string; prefer?: 'authored' | 'all' } = {}
): StudioQuestion[] {
  const track = TRACK_BY_ID.get(trackId);
  if (!track) return [];
  const { includeBank = true, lessonId } = options;
  let pool = track.questions;
  if (lessonId) pool = pool.filter((question) => question.lessonId === lessonId);
  if (!includeBank) pool = pool.filter((question) => question.origin === 'lesson');
  return pool;
}

export function getQuestionsForTopic(topicId: string): StudioQuestion[] {
  const lessons = ALL_LESSONS.filter((lesson) => lesson.topicId === topicId);
  const ids = new Set(lessons.flatMap((lesson) => lesson.questions.map((question) => question.id)));
  return ALL_QUESTIONS.filter((question) => ids.has(question.id) || (question.sourceTopicId && question.sourceTopicId === topicId));
}

/** Mock interview shape per mode. */
export const MOCK_MODES: Record<MockMode, { label: string; description: string; questions: number; minutes: number; secondsPerQuestion: number }> = {
  quick: { label: 'Warm-up', description: 'Three questions. A fast rehearsal before the real thing.', questions: 3, minutes: 12, secondsPerQuestion: 240 },
  standard: { label: 'Standard round', description: 'Five questions across the track. The classic 30-minute mock.', questions: 5, minutes: 30, secondsPerQuestion: 360 },
  deep: { label: 'Deep dive', description: 'Six questions at a senior pace. For when the loop is close.', questions: 6, minutes: 45, secondsPerQuestion: 450 },
};

export const MOCK_ORDER = ['quick', 'standard', 'deep'] as const;

export const DIFFICULTY_ORDER = ['Core', 'Senior', 'Staff'] as const;

export function trackForQuestion(question: StudioQuestion): StudioTrack | undefined {
  return getTrackById(question.trackId);
}

export function minutesLabel(minutes: number | undefined): string {
  if (!minutes) return '';
  if (minutes < 1) return `${Math.round(minutes * 60)} sec`;
  return `${minutes} min`;
}
