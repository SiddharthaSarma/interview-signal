import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  FileText,
  Route,
  Sparkles,
  X,
} from 'lucide-react';
import { CATEGORY_ORDER, TOPICS } from '../data/topics';
import {
  CURRICULUM,
  STAGES,
  getPracticeBacklog,
  type CurriculumEntry,
} from '../data/curriculum';
import { CATEGORY_META } from './category-meta';
import { ALL_LESSONS, getLessonsForTopic } from './content';
import { MAP_VIEW_LABELS, disciplineTone, practicePlan, topicHref } from './curriculum-ui';
import { paths } from './router';
import type { Category } from '../types';

type MapView = 'all' | 'studio' | 'archive' | 'now';
const MAP_VIEWS: MapView[] = ['all', 'studio', 'archive', 'now'];

const topicById = new Map(TOPICS.map((topic) => [topic.id, topic]));

const MapRow: React.FC<{ entry: CurriculumEntry }> = ({ entry }) => {
  const topic = topicById.get(entry.topicId);
  if (!topic) return null;

  const tone = disciplineTone(entry.discipline);
  const plan = practicePlan(entry);
  const href = topicHref(entry.topicId);
  const firstLesson = getLessonsForTopic(entry.topicId)[0];
  const studioBacked = entry.backed === 'studio';

  return (
    <article className="library-item map-row">
      <span className={`library-item-icon map-row-order tone-${tone}`} aria-hidden="true">
        {String(entry.order).padStart(2, '0')}
      </span>
      <div className="library-item-main">
        <div className="library-item-title-row">
          <h3 className="library-item-title">
            <a href={`#${href}`}>{topic.title}</a>
          </h3>
          {studioBacked ? (
            <span className={`library-badge library-badge--studio tone-${tone}`}>
              <Sparkles size={11} aria-hidden="true" /> Studio-backed
            </span>
          ) : (
            <span className="library-badge library-badge--archive">
              <FileText size={11} aria-hidden="true" /> Full notes
            </span>
          )}
          <span className={`path-pill path-pill--${plan.kind}`} title={plan.detail}>
            {plan.text}
          </span>
        </div>
        <p className="library-item-sub map-row-sub">{plan.detail}</p>
      </div>
      <div className="library-item-actions">
        {firstLesson && (
          <a className="btn btn-signal btn-sm" href={`#${paths.lesson(firstLesson.id)}`}>
            <BookOpen size={13} aria-hidden="true" /> Study lesson
            <ArrowRight size={13} aria-hidden="true" />
          </a>
        )}
        {studioBacked && (
          <a className="btn btn-outline btn-sm" href={`#${paths.reference(entry.topicId)}`}>
            <FileText size={13} aria-hidden="true" /> Reference
            <ArrowUpRight size={13} aria-hidden="true" />
          </a>
        )}
        <a className="btn btn-outline btn-sm" href={`#${paths.notes(entry.topicId)}`}>
          <FileText size={13} aria-hidden="true" /> Full notes
          <ArrowUpRight size={13} aria-hidden="true" />
        </a>
      </div>
    </article>
  );
};

/**
 * The learning map: all 125 topics in curriculum order, grouped by discipline
 * and stage. It renders the 104 archive-only topics alongside the 21 studio-backed
 * ones, with each topic's practice target/priority and the raw material behind it.
 */
export const MapPage: React.FC<{ initialDiscipline?: Category }> = ({ initialDiscipline }) => {
  const [category, setCategory] = useState<Category | 'All'>(initialDiscipline ?? 'All');
  const [view, setView] = useState<MapView>('all');

  const studioCount = useMemo(() => CURRICULUM.filter((entry) => entry.backed === 'studio').length, []);
  const archiveCount = CURRICULUM.length - studioCount;
  const nowCount = useMemo(() => getPracticeBacklog('now').length, []);
  const disciplineCounts = useMemo(() => {
    const counts = new Map<Category, number>();
    for (const entry of CURRICULUM) counts.set(entry.discipline, (counts.get(entry.discipline) ?? 0) + 1);
    return counts;
  }, []);

  const viewCounts: Record<MapView, number> = {
    all: CURRICULUM.length,
    studio: studioCount,
    archive: archiveCount,
    now: nowCount,
  };

  const filtered = useMemo(
    () =>
      CURRICULUM.filter((entry) => {
        if (category !== 'All' && entry.discipline !== category) return false;
        if (view === 'studio') return entry.backed === 'studio';
        if (view === 'archive') return entry.backed === 'archive';
        if (view === 'now') return entry.practice.priority === 'now';
        return true;
      }),
    [category, view]
  );

  const groups = useMemo(
    () =>
      CATEGORY_ORDER.map((discipline) => {
        const entries = filtered.filter((entry) => entry.discipline === discipline);
        if (entries.length === 0) return null;
        const stageList = STAGES.filter((stage) => stage.discipline === discipline)
          .sort((a, b) => a.order - b.order)
          .map((stage) => ({
            stage,
            entries: entries.filter((entry) => entry.stage === stage.id).sort((a, b) => a.order - b.order),
          }))
          .filter((group) => group.entries.length > 0);
        return { discipline, stageList, total: disciplineCounts.get(discipline) ?? entries.length };
      }).filter((group): group is NonNullable<typeof group> => group !== null),
    [filtered, disciplineCounts]
  );

  const hasFilters = category !== 'All' || view !== 'all';
  const clearFilters = () => {
    setCategory('All');
    setView('all');
  };

  return (
    <div className="page library-page map-page">
      <header className="page-head page-enter">
        <div>
          <p className="eyebrow">
            <span className="eyebrow-dot" aria-hidden="true" />
            Learn · the map
          </p>
          <h1 className="display page-title">
            The whole shelf, <em>in order.</em>
          </h1>
          <p className="lede page-lede">
            Every one of the {CURRICULUM.length} topics in learning order — {studioCount} studio-backed topics that run the
            full loop, and {archiveCount} original full notes placed in the same sequence. Each row shows what the topic
            needs to join the practice loop and what raw material is already there.
          </p>
        </div>
        <div className="page-head-stats" aria-label="Learning map totals">
          <div className="head-stat">
            <span className="head-stat-value">{CURRICULUM.length}</span>
            <span className="head-stat-label">topics in order</span>
          </div>
          <div className="head-stat">
            <span className="head-stat-value">{STAGES.length}</span>
            <span className="head-stat-label">stages</span>
          </div>
          <div className="head-stat">
            <span className="head-stat-value">{studioCount}</span>
            <span className="head-stat-label">studio-backed</span>
          </div>
          <div className="head-stat">
            <span className="head-stat-value">{archiveCount}</span>
            <span className="head-stat-label">full notes only</span>
          </div>
        </div>
      </header>

      <div className="library-toolbar card map-toolbar">
        <div className="map-filter-row">
          <span className="map-filter-label">Show</span>
          <div className="library-filters" role="group" aria-label="Filter by backing or practice state">
            {MAP_VIEWS.map((option) => (
              <button
                key={option}
                type="button"
                className={`library-filter${view === option ? ' is-active' : ''}`}
                onClick={() => setView(option)}
                aria-pressed={view === option}
              >
                {MAP_VIEW_LABELS[option]}
                <span className="library-filter-count">{viewCounts[option]}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="map-filter-row">
          <span className="map-filter-label">Discipline</span>
          <div className="library-filters" role="group" aria-label="Filter by discipline">
            <button
              type="button"
              className={`library-filter${category === 'All' ? ' is-active' : ''}`}
              onClick={() => setCategory('All')}
              aria-pressed={category === 'All'}
            >
              All disciplines
              <span className="library-filter-count">{CURRICULUM.length}</span>
            </button>
            {CATEGORY_ORDER.map((discipline) => (
              <button
                key={discipline}
                type="button"
                className={`library-filter${category === discipline ? ' is-active' : ''}`}
                onClick={() => setCategory(discipline)}
                aria-pressed={category === discipline}
              >
                {discipline}
                <span className="library-filter-count">{disciplineCounts.get(discipline) ?? 0}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="library-results-head">
        <p>
          {hasFilters ? (
            <>
              Showing <strong>{filtered.length}</strong> of {CURRICULUM.length} topics
              {category !== 'All' ? ` in ${category}` : ''}
              {view !== 'all' ? ` · ${MAP_VIEW_LABELS[view]}` : ''}
            </>
          ) : (
            <>
              All <strong>{CURRICULUM.length}</strong> topics in learning order — {studioCount} studio-backed,{' '}
              {archiveCount} full notes only, {nowCount} marked <strong>practice now</strong>
            </>
          )}
        </p>
        <div className="library-results-actions">
          {hasFilters && (
            <button type="button" className="text-btn text-btn--muted" onClick={clearFilters}>
              Clear filters <X size={13} aria-hidden="true" />
            </button>
          )}
          <a className="text-btn text-btn--muted" href={`#${paths.library}`}>
            Shelf view <ArrowUpRight size={13} aria-hidden="true" />
          </a>
        </div>
      </div>

      {groups.length === 0 ? (
        <div className="library-empty card">
          <span className="library-empty-icon" aria-hidden="true">
            <Route size={28} />
          </span>
          <h2 className="library-empty-title">Nothing in that slice of the map.</h2>
          <p>
            Try another discipline or show every topic — the full map covers {CURRICULUM.length} topics, including{' '}
            {archiveCount} original full notes.
          </p>
          <button type="button" className="btn btn-ink" onClick={clearFilters}>
            Show every topic
          </button>
        </div>
      ) : (
        <div className="library-groups map-groups">
          {groups.map(({ discipline, stageList, total }) => {
            const meta = CATEGORY_META[discipline];
            const shownCount = stageList.reduce((count, stage) => count + stage.entries.length, 0);
            return (
              <section
                className={`library-group map-group tone-${meta.tone}`}
                key={discipline}
                aria-labelledby={`map-${discipline}`}
              >
                <div className="library-group-head">
                  <span className={`library-group-icon tone-${meta.tone}`} aria-hidden="true">
                    {meta.icon}
                  </span>
                  <div>
                    <h2 id={`map-${discipline}`} className="library-group-title">
                      {discipline}
                    </h2>
                    <p className="library-group-blurb">
                      {meta.blurb} · {hasFilters ? `${shownCount} of ${total}` : total} topic{total === 1 ? '' : 's'} ·{' '}
                      {stageList.length} stage{stageList.length === 1 ? '' : 's'}
                    </p>
                  </div>
                </div>
                <div className="map-stages">
                  {stageList.map(({ stage, entries }) => (
                    <div className="map-stage" key={stage.id}>
                      <div className="map-stage-head">
                        <span className="map-stage-step">Stage {String(stage.order).padStart(2, '0')}</span>
                        <h3 className="map-stage-title">{stage.title}</h3>
                        <span className="map-stage-count">
                          {entries.length} topic{entries.length === 1 ? '' : 's'}
                        </span>
                        <p className="map-stage-summary">{stage.summary}</p>
                      </div>
                      <div className="library-list map-list">
                        {entries.map((entry) => (
                          <MapRow key={entry.topicId} entry={entry} />
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}

      <aside className="library-foot card" aria-label="How to read the learning map">
        <span className="library-foot-icon" aria-hidden="true">
          <Route size={18} />
        </span>
        <p>
          <strong>How to read a row:</strong> the number is the topic&apos;s place in its stage; the pill is its practice
          plan — <em>In the loop</em> means lessons or the question bank already back it, while <em>Recall cards</em>,{' '}
          <em>Drill pack</em> and <em>Guided lesson</em> mark the planned pack and its priority, with the note&apos;s
          follow-ups, Q&amp;A or code as the raw material. <a href={`#${paths.library}`}>Shelf view</a> lists the same {CURRICULUM.length}
          topics grouped by category and section, and the <a href={`#${paths.learn}`}>guided tracks</a> hold the {ALL_LESSONS.length}
          studio lessons. Practice-plan tags are editorial targets, not available features yet.
        </p>
      </aside>
    </div>
  );
};
