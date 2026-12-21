import { getTrackById } from './content';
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
 * Draw a mock round from a track: a mix of lesson-linked prompts and (where
 * available) bank questions, so a round feels like a real loop rather than a quiz.
 */
export function pickMockQuestions(track: StudioTrack, count: number): StudioQuestion[] {
  const authored = shuffle(track.authoredQuestions);
  const bank = shuffle(track.questions.filter((question) => question.origin === 'bank'));
  const target = Math.min(count, track.questions.length);
  if (bank.length === 0) return authored.slice(0, target);

  const authoredTarget = Math.min(authored.length, Math.max(1, Math.ceil(target * 0.6)));
  const chosen: StudioQuestion[] = [...authored.slice(0, authoredTarget), ...bank.slice(0, target - authoredTarget)];

  if (chosen.length < target) {
    const chosenIds = new Set(chosen.map((question) => question.id));
    const rest = shuffle(track.questions.filter((question) => !chosenIds.has(question.id)));
    chosen.push(...rest.slice(0, target - chosen.length));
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
