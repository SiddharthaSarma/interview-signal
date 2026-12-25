/**
 * The curriculum map — the learning-path and practice-plan layer over the
 * 125-topic reference catalog.
 *
 * `curriculum.json` is the data: a stage registry (29 stages across the seven
 * disciplines) plus exactly one entry per catalog topic. Each entry says where
 * the topic sits in a learning sequence (`track`, `stage`, `order`), what to
 * read first (`prereqs`), what to read next to it (`related`), and what it
 * needs to join the learn → recall → say → prove loop
 * (`practice.target` / `practice.priority`).
 *
 * `scripts/validate-curriculum.mjs` (`npm run validate:curriculum`) is the
 * gate: it pins the 125 entries and 29 stages, rejects unknown/duplicate ids,
 * keeps the per-discipline counts aligned with the catalog, checks stage
 * order, prerequisite ordering and acyclicity, keeps `related` symmetric,
 * ties studio/archive backing to the real lessons and bank, and cross-checks
 * that the HLD overview, AI inference overview and LLD hub still list the
 * mapped order. `scripts/derive-curriculum.mjs` (`npm run derive:curriculum`)
 * prints the derived hub order and link-graph evidence used to maintain the
 * map.
 *
 * The map is additive: it does not change Learn tracks, the Library or the
 * structured-reference split. Archive topics stay out of `tracks.json`
 * modules until they actually gain a lesson/bank backing; when one does, its
 * entry flips `backed` to `studio` and the tracked lesson joins the module.
 */
import curriculumData from './curriculum.json';
import type { Category } from '../types';

export type TrackId = 'dsa' | 'lld' | 'hld' | 'ai' | 'frontend';

/** What a topic needs to enter the practice loop. */
export type PracticeTarget =
  | 'reference' // keep as a reference-only note / hub / path
  | 'cards' // add a recall deck
  | 'drill' // recall cards + 2–3 model-answer prompts (Answer lab / mock)
  | 'lesson' // full guided lesson: sections, checks, lens, cards, 2 questions
  | 'bank'; // already backed by an extracted AI question bank

/** Backlog status. `done` is reserved for studio-backed topics already in the loop. */
export type PracticePriority = 'done' | 'now' | 'next' | 'later';

/** Where the raw practice material already lives in the note. */
export type PracticeSource = 'studio' | 'followups' | 'qa' | 'code' | 'prose' | 'none';

export type Backing = 'studio' | 'archive';

export interface CurriculumStage {
  id: string;
  discipline: Category;
  /** Guided track id, or null for the Basics/Career disciplines (no track yet). */
  track: TrackId | null;
  /** 1-based order of the stage within its discipline. */
  order: number;
  title: string;
  summary: string;
}

export interface CurriculumEntry {
  topicId: string;
  discipline: Category;
  track: TrackId | null;
  /** Stage id in the stage registry. */
  stage: string;
  /** 1-based order of the topic within its stage. */
  order: number;
  /** Read-first topic ids (soft edges; acyclic). */
  prereqs: string[];
  /** Symmetric "see also" topic ids (frontend ↔ HLD twins, basics ↔ tracks, …). */
  related: string[];
  practice: {
    target: PracticeTarget;
    priority: PracticePriority;
    source: PracticeSource;
  };
  /** Current backing in the studio: `studio` = lesson or bank backed; `archive` = full notes only. */
  backed: Backing;
}

export interface Curriculum {
  stages: CurriculumStage[];
  entries: CurriculumEntry[];
}

const curriculum = curriculumData as unknown as Curriculum;

export const TRACK_IDS: readonly TrackId[] = ['dsa', 'lld', 'hld', 'ai', 'frontend'];

/** The seven disciplines in shelf display order. */
export const DISCIPLINE_ORDER: readonly Category[] = ['Basics', 'DSA', 'LLD', 'Frontend', 'HLD', 'AI', 'Career'];

/** Stage registry, in data order. */
export const STAGES: readonly CurriculumStage[] = curriculum.stages;

/** All 125 curriculum entries, in data order (by track, then stage, then order). */
export const CURRICULUM: readonly CurriculumEntry[] = curriculum.entries;

export const PRACTICE_TARGET_LABELS: Record<PracticeTarget, string> = {
  reference: 'Reference only',
  cards: 'Recall cards',
  drill: 'Drill pack',
  lesson: 'Guided lesson',
  bank: 'Question bank',
};

export const STAGE_BY_ID: ReadonlyMap<string, CurriculumStage> = new Map(
  STAGES.map((stage) => [stage.id, stage])
);

export const CURRICULUM_BY_TOPIC: ReadonlyMap<string, CurriculumEntry> = new Map(
  CURRICULUM.map((entry) => [entry.topicId, entry])
);

const STAGE_ORDER = new Map(STAGES.map((stage) => [stage.id, stage.order]));

function compareEntries(a: CurriculumEntry, b: CurriculumEntry): number {
  if (a.discipline !== b.discipline) {
    return DISCIPLINE_ORDER.indexOf(a.discipline) - DISCIPLINE_ORDER.indexOf(b.discipline);
  }
  const stageDelta = (STAGE_ORDER.get(a.stage) ?? 0) - (STAGE_ORDER.get(b.stage) ?? 0);
  return stageDelta !== 0 ? stageDelta : a.order - b.order;
}

/** The entry for a catalog topic, if the map covers it (currently every topic). */
export function getCurriculumEntry(topicId: string | null | undefined): CurriculumEntry | undefined {
  return topicId ? CURRICULUM_BY_TOPIC.get(topicId) : undefined;
}

/** The stage metadata for a stage id. */
export function getStage(stageId: string | null | undefined): CurriculumStage | undefined {
  return stageId ? STAGE_BY_ID.get(stageId) : undefined;
}

/** The topics of one stage, in order. */
export function getStageSequence(stageId: string): CurriculumEntry[] {
  return CURRICULUM.filter((entry) => entry.stage === stageId).sort(compareEntries);
}

/** Every topic in one discipline (Basics … Career), in learning order. */
export function getDisciplineSequence(discipline: Category): CurriculumEntry[] {
  return CURRICULUM.filter((entry) => entry.discipline === discipline).sort(compareEntries);
}

/** Every topic in one guided track, in learning order. */
export function getTrackSequence(track: TrackId): CurriculumEntry[] {
  return CURRICULUM.filter((entry) => entry.track === track).sort(compareEntries);
}

/** The archive-only practice backlog for a priority, in curriculum order. */
export function getPracticeBacklog(priority: Exclude<PracticePriority, 'done'>): CurriculumEntry[] {
  return CURRICULUM.filter(
    (entry) => entry.backed === 'archive' && entry.practice.priority === priority
  ).sort(compareEntries);
}

/** Read-first topic ids for a topic (empty for a starting topic). */
export function getPrerequisiteTopicIds(topicId: string): string[] {
  return CURRICULUM_BY_TOPIC.get(topicId)?.prereqs ?? [];
}

/** Symmetric "see also" topic ids for a topic. */
export function getRelatedTopicIds(topicId: string): string[] {
  return CURRICULUM_BY_TOPIC.get(topicId)?.related ?? [];
}
