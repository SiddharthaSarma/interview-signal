import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Blocks,
  BookOpen,
  Code2,
  FileText,
  LayoutGrid,
  MessagesSquare,
  Network,
  Search,
  Sparkles,
  TrendingUp,
  X,
} from 'lucide-react';
import { TOPICS, CATEGORY_ORDER, CATEGORY_SECTION_ORDER } from '../data/topics';
import {
  ALL_LESSONS,
  ARCHIVE_TOPIC_IDS,
  BANK_QUESTIONS,
  STUDIO_TOPIC_IDS,
  getLessonsForTopic,
  getTrackById,
} from './content';
import { paths } from './router';
import type { Category } from '../types';

const CATEGORY_META: Record<Category, { icon: React.ReactNode; tone: string; blurb: string }> = {
  Basics: { icon: <BookOpen size={17} aria-hidden="true" />, tone: 'gold', blurb: 'Languages and notation' },
  DSA: { icon: <Code2 size={17} aria-hidden="true" />, tone: 'orange', blurb: 'Patterns and problem solving' },
  LLD: { icon: <Blocks size={17} aria-hidden="true" />, tone: 'gold', blurb: 'OOP, principles and machine coding' },
  HLD: { icon: <Network size={17} aria-hidden="true" />, tone: 'blue', blurb: 'Distributed systems and architecture' },
  AI: { icon: <Sparkles size={17} aria-hidden="true" />, tone: 'violet', blurb: 'ML, LLM apps, agents and inference' },
  Frontend: { icon: <LayoutGrid size={17} aria-hidden="true" />, tone: 'rose', blurb: 'UI systems and product design' },
  Career: { icon: <TrendingUp size={17} aria-hidden="true" />, tone: 'gold', blurb: 'Growth and staff-level scope' },
};

function normalizeSearch(value: string): string {
  return value.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
}

/**
 * A topic is studio-backed when it has guided lessons or bank questions behind
 * it; everything else is archive-only and opens its original full note.
 */
function countBankQuestions(topicId: string): number {
  return BANK_QUESTIONS.filter((question) => question.sourceTopicId === topicId).length;
}

const LibraryItem: React.FC<{ topic: (typeof TOPICS)[number]; index: number }> = ({ topic, index }) => {
  const lessons = getLessonsForTopic(topic.id);
  const firstLesson = lessons[0];
  const track = firstLesson ? getTrackById(firstLesson.trackId) : undefined;
  const bankCount = countBankQuestions(topic.id);
  const hasLessons = lessons.length > 0;
  const hasBank = bankCount > 0;
  const studioBacked = hasLessons || hasBank;
  const meta = CATEGORY_META[topic.category];
  const tone = track?.tone ?? meta.tone;
  const Icon = React.cloneElement(meta.icon as React.ReactElement<{ size?: number }>, { size: 17 });
  const titleHref = `#${studioBacked ? paths.reference(topic.id) : paths.notes(topic.id)}`;
  const sourceLabel = hasLessons
    ? track
      ? `Also in ${track.title}`
      : 'Guided lessons available'
    : hasBank
      ? `${topic.category} question bank`
      : 'Original deep-dive note';
  return (
    <article className="library-item page-enter" style={{ animationDelay: `${Math.min(index, 8) * 28}ms` }}>
      <span className={`library-item-icon tone-${tone}`} aria-hidden="true">{Icon}</span>
      <div className="library-item-main">
        <div className="library-item-title-row">
          <h3 className="library-item-title">
            <a href={titleHref}>{topic.title}</a>
          </h3>
          {topic.badge && <span className="library-badge">{topic.badge}</span>}
          {hasLessons ? (
            <span className={`library-badge library-badge--studio tone-${tone}`}>
              <Sparkles size={11} aria-hidden="true" /> {lessons.length} studio lesson{lessons.length === 1 ? '' : 's'}
            </span>
          ) : hasBank ? (
            <span className={`library-badge library-badge--bank tone-${tone}`}>
              <MessagesSquare size={11} aria-hidden="true" /> {bankCount} bank question{bankCount === 1 ? '' : 's'}
            </span>
          ) : (
            <span className="library-badge library-badge--archive">
              <FileText size={11} aria-hidden="true" /> Original notes
            </span>
          )}
          {studioBacked && (
            <span className="library-badge library-badge--notes">
              <FileText size={11} aria-hidden="true" /> Full notes
            </span>
          )}
        </div>
        <p className="library-item-sub">
          {meta.blurb}
          {topic.section ? ` · ${topic.section}` : ''}
          {` · ${sourceLabel}`}
        </p>
      </div>
      <div className="library-item-actions">
        {firstLesson && (
          <a className="btn btn-signal btn-sm" href={`#${paths.lesson(firstLesson.id)}`}>
            <BookOpen size={14} aria-hidden="true" /> Study lesson
            <ArrowRight size={14} aria-hidden="true" />
          </a>
        )}
        {studioBacked && (
          <a className="btn btn-outline btn-sm" href={`#${paths.reference(topic.id)}`}>
            <FileText size={14} aria-hidden="true" /> Reference
            <ArrowUpRight size={14} aria-hidden="true" />
          </a>
        )}
        <a className="btn btn-outline btn-sm" href={`#${paths.notes(topic.id)}`}>
          <FileText size={14} aria-hidden="true" /> {studioBacked ? 'Full notes' : 'Read full notes'}
          <ArrowUpRight size={14} aria-hidden="true" />
        </a>
      </div>
    </article>
  );
};

export const LibraryPage: React.FC = () => {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<Category | 'All'>('All');
  const normalized = normalizeSearch(query);

  const counts = useMemo(() => {
    const map: Record<string, number> = { All: TOPICS.length };
    for (const topic of TOPICS) map[topic.category] = (map[topic.category] ?? 0) + 1;
    return map;
  }, []);

  const filtered = useMemo(() => {
    return TOPICS.filter((topic) => {
      if (category !== 'All' && topic.category !== category) return false;
      if (!normalized) return true;
      const lessons = getLessonsForTopic(topic.id);
      const lessonTitles = lessons.map((lesson) => lesson.title).join(' ');
      const bankLabel = countBankQuestions(topic.id) > 0 ? 'question bank questions' : '';
      return normalizeSearch(
        `${topic.title} ${topic.category} ${topic.section ?? ''} ${topic.id} ${lessonTitles} ${bankLabel}`
      ).includes(normalized);
    });
  }, [category, normalized]);

  const grouped = useMemo(() => {
    const result: { category: Category; topics: typeof TOPICS; sections?: { title: string; topics: typeof TOPICS }[] }[] = [];
    for (const cat of CATEGORY_ORDER) {
      const topics = filtered.filter((topic) => topic.category === cat);
      if (topics.length === 0) continue;
      const sectionOrder = CATEGORY_SECTION_ORDER[cat];
      if (sectionOrder) {
        const sections = sectionOrder
          .map((title) => ({ title, topics: topics.filter((topic) => topic.section === title) }))
          .filter((section) => section.topics.length > 0);
        const leftovers = topics.filter((topic) => !sectionOrder.includes(topic.section ?? ''));
        if (leftovers.length > 0) sections.push({ title: `More in ${cat}`, topics: leftovers });
        // A single subgroup heading would just repeat the category header — flatten it.
        if (sections.length === 1) {
          result.push({ category: cat, topics });
        } else {
          result.push({ category: cat, topics, sections });
        }
      } else {
        result.push({ category: cat, topics });
      }
    }
    return result;
  }, [filtered]);

  const clearFilters = () => {
    setQuery('');
    setCategory('All');
  };

  return (
    <div className="page library-page">
      <header className="page-head page-enter">
        <div>
          <p className="eyebrow">
            <span className="eyebrow-dot" aria-hidden="true" />
            Library · reference
          </p>
          <h1 className="display page-title">
            The long shelf. <em>Go deeper.</em>
          </h1>
          <p className="lede page-lede">
            All {TOPICS.length} original deep-dive notes are back on the shelf — code, tables and diagrams included. {STUDIO_TOPIC_IDS.size} studio-backed topics keep a structured reference built from the {ALL_LESSONS.length} guided lessons and the AI question bank, with the original note one click away; the other {ARCHIVE_TOPIC_IDS.size} open straight into the original full notes.
          </p>
        </div>
        <div className="page-head-stats" aria-label="Library totals">
          <div className="head-stat">
            <span className="head-stat-value">{TOPICS.length}</span>
            <span className="head-stat-label">reference topics</span>
          </div>
          <div className="head-stat">
            <span className="head-stat-value">{STUDIO_TOPIC_IDS.size}</span>
            <span className="head-stat-label">studio-backed</span>
          </div>
          <div className="head-stat">
            <span className="head-stat-value">{ARCHIVE_TOPIC_IDS.size}</span>
            <span className="head-stat-label">original notes</span>
          </div>
          <div className="head-stat">
            <span className="head-stat-value">{ALL_LESSONS.length}</span>
            <span className="head-stat-label">guided lessons</span>
          </div>
        </div>
      </header>

      <div className="library-toolbar card">
        <div className="library-search">
          <Search size={17} aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search the reference shelf — try “caching”, “KV”, “Vue”…"
            aria-label="Search reference topics"
          />
          {query && (
            <button type="button" className="library-search-clear" onClick={() => setQuery('')} aria-label="Clear search">
              <X size={15} />
            </button>
          )}
        </div>
        <div className="library-filters" role="group" aria-label="Filter by discipline">
          {(['All', ...CATEGORY_ORDER] as (Category | 'All')[]).map((cat) => (
            <button
              key={cat}
              type="button"
              className={`library-filter${category === cat ? ' is-active' : ''}`}
              onClick={() => setCategory(cat)}
              aria-pressed={category === cat}
            >
              {cat === 'All' ? 'All topics' : cat}
              <span className="library-filter-count">{counts[cat] ?? 0}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="library-results-head">
        <p>
          {normalized ? (
            <>Showing <strong>{filtered.length}</strong> topic{filtered.length === 1 ? '' : 's'} matching “{query}”{category !== 'All' ? ` in ${category}` : ''}</>
          ) : category === 'All' ? (
            <>Showing all <strong>{TOPICS.length}</strong> reference topics, grouped by discipline</>
          ) : (
            <><strong>{filtered.length}</strong> topic{filtered.length === 1 ? '' : 's'} in {category} · {CATEGORY_META[category].blurb}</>
          )}
        </p>
        {(query || category !== 'All') && (
          <button type="button" className="text-btn text-btn--muted" onClick={clearFilters}>
            Clear filters <X size={13} aria-hidden="true" />
          </button>
        )}
      </div>

      {filtered.length === 0 ? (
        <div className="library-empty card">
          <span className="library-empty-icon" aria-hidden="true"><FileText size={28} /></span>
          <h2 className="library-empty-title">Nothing on the shelf matches that.</h2>
          <p>Try a shorter phrase like “cache” or “agent”, or search across everything with <kbd className="kbd">⌘</kbd> <kbd className="kbd">K</kbd>.</p>
          <button type="button" className="btn btn-ink" onClick={clearFilters}>Show all topics</button>
        </div>
      ) : normalized ? (
        <div className="library-list card">
          {filtered.map((topic, index) => (
            <LibraryItem key={topic.id} topic={topic} index={index} />
          ))}
        </div>
      ) : (
        <div className="library-groups">
          {grouped.map((group) => {
            const meta = CATEGORY_META[group.category];
            return (
              <section className="library-group" key={group.category} aria-labelledby={`library-${group.category}`}>
                <div className="library-group-head">
                  <span className={`library-group-icon tone-${meta.tone}`} aria-hidden="true">{meta.icon}</span>
                  <div>
                    <h2 id={`library-${group.category}`} className="library-group-title">{group.category}</h2>
                    <p className="library-group-blurb">
                      {meta.blurb} · {group.topics.length} topic{group.topics.length === 1 ? '' : 's'}
                    </p>
                  </div>
                </div>
                {group.sections ? (
                  group.sections.map((section) => (
                    <div className="library-subgroup" key={section.title}>
                      <p className="library-subhead">{section.title} <span>{section.topics.length}</span></p>
                      <div className="library-list card">
                        {section.topics.map((topic, index) => (
                          <LibraryItem key={topic.id} topic={topic} index={index} />
                        ))}
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="library-list card">
                    {group.topics.map((topic, index) => (
                      <LibraryItem key={topic.id} topic={topic} index={index} />
                    ))}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}

      <aside className="library-foot card" aria-label="About the reference shelf">
        <span className="library-foot-icon" aria-hidden="true"><Sparkles size={18} /></span>
        <p>
          Looking for the guided version? <a href={`#${paths.learn}`}>Browse the five learning tracks</a> — each lesson pairs one idea with recall checks and the interview lens. Studio-backed topics keep both a structured reference and the original full note; the {ARCHIVE_TOPIC_IDS.size} archive-only topics open their original deep dives, with code, tables and diagrams intact.
        </p>
      </aside>
    </div>
  );
};
