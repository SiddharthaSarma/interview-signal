/**
 * UI adapters over the curriculum map (`src/data/curriculum.ts`): discipline
 * tones, canonical topic links and the practice-plan labels shared by the
 * learning map, the path strip on note/reference pages, and search.
 */
import {
  type CurriculumEntry,
  type PracticeSource,
  type TrackId,
} from '../data/curriculum';
import type { Category } from '../types';
import type { Tone } from './types';
import { CATEGORY_META } from './category-meta';
import { getBankQuestionsForTopic, getLessonsForTopic, isStudioTopic } from './content';
import { paths } from './router';

/** Guided track id → catalog discipline. */
const TRACK_DISCIPLINE: Record<TrackId, Category> = {
  dsa: 'DSA',
  lld: 'LLD',
  hld: 'HLD',
  ai: 'AI',
  frontend: 'Frontend',
};

export function disciplineForTrack(trackId: string): Category | undefined {
  return TRACK_DISCIPLINE[trackId as TrackId];
}

export function disciplineTone(discipline: Category): Tone {
  return CATEGORY_META[discipline].tone;
}

export type TopicHrefMode = 'canonical' | 'notes';

/**
 * Canonical link for a topic: the structured reference for studio-backed
 * topics and the full notes for archive-only topics. `notes` keeps every link
 * inside the full-notes layer (used by the archive reader's path strip).
 */
export function topicHref(topicId: string, mode: TopicHrefMode = 'canonical'): string {
  if (mode === 'notes') return paths.notes(topicId);
  return isStudioTopic(topicId) ? paths.reference(topicId) : paths.notes(topicId);
}

export type PracticeKind = 'done' | 'now' | 'next' | 'later' | 'reference';

export interface PracticePlanDisplay {
  /** Short pill label, e.g. "In the loop", "Drill pack · now", "Reference only". */
  text: string;
  /** Pill colour family. */
  kind: PracticeKind;
  /** One-sentence explanation shown under map rows and used as the pill's title. */
  detail: string;
}

const SOURCE_DETAIL: Record<PracticeSource, string> = {
  studio: '',
  followups: 'the note already ends with follow-up questions',
  qa: 'the note already carries interview Q&A',
  code: 'runnable code is already in the repo',
  prose: 'prompts still need authoring from the note',
  none: '',
};

const PRIORITY_DETAIL: Record<'now' | 'next' | 'later', string> = {
  now: 'Next up in the practice backlog.',
  next: 'Queued after the now list.',
  later: 'Parked for later.',
};

/**
 * Turn a curriculum entry's practice plan into the pill + sentence the UI
 * shows. Studio-backed topics are already in the loop; archive topics state
 * the planned target, priority and where the raw practice material lives.
 */
export function practicePlan(entry: CurriculumEntry): PracticePlanDisplay {
  const { target, priority, source } = entry.practice;

  if (entry.backed === 'studio') {
    const bankCount = getBankQuestionsForTopic(entry.topicId).length;
    const lessonCount = getLessonsForTopic(entry.topicId).length;
    if (target === 'bank' || bankCount > 0) {
      return {
        text: 'In the loop',
        kind: 'done',
        detail: `Backed by ${bankCount || 'the'} question bank question${bankCount === 1 || bankCount === 0 ? '' : 's'} — rehearse in the Answer lab and the AI mock room.`,
      };
    }
    if (target === 'lesson' || lessonCount > 0) {
      return {
        text: 'In the loop',
        kind: 'done',
        detail: `Backed by ${lessonCount || 'the'} guided lesson${lessonCount === 1 || lessonCount === 0 ? '' : 's'} — checks, recall cards and authored prompts are live.`,
      };
    }
    // A studio-backed entry should always be lesson- or bank-backed; keep a
    // safe fallback so a future content type doesn't render an empty pill.
    return { text: 'In the loop', kind: 'done', detail: 'Backed by studio content.' };
  }

  if (target === 'reference') {
    return {
      text: 'Reference only',
      kind: 'reference',
      detail: 'Reference note only — no practice pack is planned here.',
    };
  }

  const targetLabel = target === 'cards' ? 'Recall cards' : target === 'lesson' ? 'Guided lesson' : 'Drill pack';
  const priorityLabel = priority === 'now' ? 'now' : priority === 'next' ? 'next' : 'later';
  const sourceHint = source === 'none' || source === 'studio' ? '' : ` — ${SOURCE_DETAIL[source]}`;
  const planned =
    target === 'cards'
      ? 'Planned recall deck only'
      : target === 'lesson'
        ? 'Planned guided lesson: sections, checks, cards and two questions'
        : 'Planned drill pack: recall cards plus 2–3 model-answer prompts';

  return {
    text: `${targetLabel} · ${priorityLabel}`,
    kind: priority === 'now' ? 'now' : priority === 'next' ? 'next' : 'later',
    detail: `${planned}${sourceHint}. ${PRIORITY_DETAIL[priority === 'now' ? 'now' : priority === 'next' ? 'next' : 'later']}`,
  };
}

/** Short label for the "show" filter on the map. */
export const MAP_VIEW_LABELS = {
  all: 'All topics',
  studio: 'Studio-backed',
  archive: 'Full notes only',
  now: 'Practice now',
} as const;
