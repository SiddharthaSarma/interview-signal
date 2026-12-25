import { getTrackById, isLongFormQuestion, questionFamilyKey } from './content';
import { MOCK_MODES } from './progress';
import type { AnswerRating, MockItem, MockMode, StudioQuestion, StudioTrack } from './types';

export interface ActiveMock {
  trackId: string;
  mode: MockMode;
  questions: StudioQuestion[];
  startedAt: number;
}

function shuffle<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Short-form pool eligible for a timed mock round. Long timed prompts (design
 * rounds, staff scenarios, hands-on labs, 20+ minute exercises) are practised
 * in the Answer lab / as written exercises, not mixed into a 12-45 minute
 * spoken round. If a track has only long-form prompts, use them rather than
 * returning an empty round.
 */
export function mockEligiblePool(questions: StudioQuestion[], count: number): StudioQuestion[] {
  const shortForm = questions.filter((question) => !isLongFormQuestion(question));
  // Do not reintroduce a long timed prompt merely because the short pool is
  // smaller than the requested round. A shorter round preserves the contract;
  // only a genuinely all-long-form track uses the unfiltered fallback.
  return shortForm.length > 0 ? shortForm : questions;
}

/**
 * Draw a mock round from a track: a mix of lesson-linked prompts and (where
 * available) bank questions, so a round feels like a real loop rather than a quiz.
 *
 * Family-aware: at most one question per `familyId` (or `variantOf` fallback)
 * may enter a round, so the refund/idempotency family, judge calibration family,
 * etc. cannot dominate or repeat; family-less questions use their own id and
 * stay independent.
 */
export function pickMockQuestions(track: StudioTrack, count: number): StudioQuestion[] {
  const pool = mockEligiblePool(track.questions, count);
  const target = Math.min(count, pool.length);
  if (target === 0) return [];

  const poolIds = new Set(pool.map((question) => question.id));
  const authored = shuffle(track.authoredQuestions.filter((question) => poolIds.has(question.id)));
  const bank = shuffle(pool.filter((question) => question.origin === 'bank'));

  const chosen: StudioQuestion[] = [];
  const chosenIds = new Set<string>();
  const usedFamilies = new Set<string>();
  const canTake = (question: StudioQuestion): boolean => {
    if (chosenIds.has(question.id)) return false;
    return !usedFamilies.has(questionFamilyKey(question));
  };
  const take = (question: StudioQuestion): void => {
    chosen.push(question);
    chosenIds.add(question.id);
    usedFamilies.add(questionFamilyKey(question));
  };

  // Lesson-linked prompts first (roughly 60% of the round), then bank prompts;
  // a family collision skips the candidate instead of repeating the family.
  const authoredTarget = bank.length === 0
    ? target
    : Math.min(authored.length, Math.max(1, Math.ceil(target * 0.6)));
  for (const question of authored) {
    if (chosen.length >= authoredTarget) break;
    if (canTake(question)) take(question);
  }
  for (const question of bank) {
    if (chosen.length >= target) break;
    if (canTake(question)) take(question);
  }
  // Backfill from both pools (e.g. when a family collision skipped an authored
  // prompt or the track has fewer authored prompts than its share).
  for (const question of shuffle([...authored, ...bank])) {
    if (chosen.length >= target) break;
    if (canTake(question)) take(question);
  }
  // Shuffle again so the round does not always open with a studio prompt.
  return shuffle(chosen).slice(0, target);
}

export function createMock(trackId: string, mode: MockMode): ActiveMock | null {
  const track = getTrackById(trackId);
  if (!track) return null;
  const questions = pickMockQuestions(track, MOCK_MODES[mode].questions);
  if (questions.length === 0) return null;
  return { trackId, mode, questions, startedAt: Date.now() };
}

const MOCK_SCORE_WEIGHT: Record<AnswerRating, number> = { nailed: 1, almost: 0.5, again: 0 };

export function scoreMockItems(items: MockItem[]): number {
  if (items.length === 0) return 0;
  const credits = items.reduce((sum, item) => sum + (MOCK_SCORE_WEIGHT[item.rating] ?? 0), 0);
  return Math.round((credits / items.length) * 100);
}

export function mockScoreLabel(score: number): string {
  if (score >= 85) return 'Strong room presence';
  if (score >= 65) return 'Nearly there';
  if (score >= 40) return 'Good bones, keep going';
  if (score > 0) return 'Brave start';
  return 'No answers scored';
}

export const ANSWER_SCAFFOLDS: Record<string, { title: string; steps: string[] }> = {
  dsa: {
    title: 'A clean coding-round arc',
    steps: [
      'Restate the problem and clarify inputs, outputs and constraints.',
      'Walk through a small example; name the brute-force baseline.',
      'Name the pattern, state the invariant, then code it cleanly.',
      'Test edge cases and state time and space complexity.',
    ],
  },
  lld: {
    title: 'A machine-coding arc',
    steps: [
      'Clarify behaviours, scope and the rules that must hold.',
      'Name the core entities and give each one a single responsibility.',
      'Sketch interfaces and relationships; walk one key flow end to end.',
      'Defend extensibility, concurrency and the trade-offs you chose.',
    ],
  },
  hld: {
    title: 'A 45-minute system design arc',
    steps: [
      'Clarify functional and non-functional requirements, then scope.',
      'Do back-of-the-envelope estimates for QPS, storage and bandwidth.',
      'Sketch the API, data model and high-level components with a request flow.',
      'Go deep on the one or two bottlenecks that decide the design.',
      'Close with failure modes, trade-offs and what you would measure.',
    ],
  },
  ai: {
    title: 'A senior AI engineering arc',
    steps: [
      'Clarify the user, workload, quality bar and operating constraints.',
      'Name the mechanism or architecture and why it fits this workload.',
      'Make the trade-off concrete with an example, metric or calculation.',
      'Cover failure modes, guardrails and what you would monitor.',
      'Close with how you would evaluate it and decide to ship.',
    ],
  },
  frontend: {
    title: 'A frontend systems arc',
    steps: [
      'Clarify user journeys, states, and the constraints that matter.',
      'Sketch the UI states and the data flow before choosing tools.',
      'Split client and server responsibilities, then go deep where it breaks.',
      'Cover performance, accessibility, consistency and failure handling.',
      'Close with how you would measure or roll it out.',
    ],
  },
};
