import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, BookOpen, CornerDownLeft, FileText, Library, MessagesSquare, RotateCcw, Search, Sparkles, X } from 'lucide-react';
import { TOPICS } from '../data/topics';
import { ALL_LESSONS, ALL_QUESTIONS, TRACKS } from './content';
import { paths } from './router';
import { Kbd } from './ui';

interface SearchPaletteProps {
  open: boolean;
  onClose: () => void;
}

interface ResultItem {
  id: string;
  group: string;
  title: string;
  subtitle: string;
  meta?: string;
  href: string;
  icon: React.ReactNode;
}

const TYPE_ICON = {
  lesson: <BookOpen size={16} aria-hidden="true" />,
  track: <Sparkles size={16} aria-hidden="true" />,
  question: <MessagesSquare size={16} aria-hidden="true" />,
  topic: <FileText size={16} aria-hidden="true" />,
  action: <ArrowRight size={16} aria-hidden="true" />,
};

function normalize(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function excerpt(text: string, max = 110): string {
  const clean = text.replace(/[*`]/g, '').replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
}

export const SearchPalette: React.FC<SearchPaletteProps> = ({ open, onClose }) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const previousFocus = useRef<Element | null>(null);

  useEffect(() => {
    if (!open) return;
    previousFocus.current = document.activeElement;
    setQuery('');
    setActiveIndex(0);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 30);
    document.body.style.overflow = 'hidden';
    return () => {
      window.clearTimeout(timer);
      document.body.style.overflow = '';
      if (previousFocus.current instanceof HTMLElement) {
        previousFocus.current.focus?.();
      }
    };
  }, [open]);

  const quickActions: ResultItem[] = useMemo(
    () => [
      {
        id: 'action-today',
        group: 'Jump to',
        title: 'Today',
        subtitle: 'Your plan, your streak, your next rep',
        href: paths.today,
        icon: TYPE_ICON.action,
      },
      {
        id: 'action-recall',
        group: 'Jump to',
        title: 'Start a recall session',
        subtitle: 'Review cards that are due — or learn new ones',
        href: paths.recall(),
        icon: <RotateCcw size={16} aria-hidden="true" />,
      },
      {
        id: 'action-interview',
        group: 'Jump to',
        title: 'Enter the mock room',
        subtitle: 'Answer interview questions under gentle time pressure',
        href: paths.interview,
        icon: TYPE_ICON.question,
      },
      {
        id: 'action-library',
        group: 'Jump to',
        title: 'Reference library',
        subtitle: 'All deep-dive notes across every discipline',
        href: paths.library,
        icon: <Library size={16} aria-hidden="true" />,
      },
    ],
    []
  );

  const results: ResultItem[] = useMemo(() => {
    const q = normalize(query);
    if (!q) return quickActions;
    const tokens = q.split(' ').filter(Boolean);
    const matches = (haystack: string, weight = 1): number => {
      const text = normalize(haystack);
      if (!tokens.every((token) => text.includes(token))) return 0;
      let score = weight;
      if (text === q) score += 20 * weight;
      else if (text.startsWith(q)) score += 12 * weight;
      else if (text.includes(q)) score += 6 * weight;
      return score;
    };

    const lessons: (ResultItem & { score: number })[] = ALL_LESSONS.map((lesson) => {
      const score = matches(`${lesson.title} ${lesson.promise} ${lesson.mentalModel} ${lesson.trackTitle} ${lesson.moduleTitle}`, 3);
      return {
        id: `lesson-${lesson.id}`,
        group: 'Lessons',
        title: lesson.title,
        subtitle: `${lesson.trackTitle} · ${lesson.moduleTitle}`,
        meta: `${lesson.minutes} min`,
        href: paths.lesson(lesson.id),
        icon: TYPE_ICON.lesson,
        score,
      };
    }).filter((item) => item.score > 0);

    const tracks: (ResultItem & { score: number })[] = TRACKS.map((track) => {
      const score = matches(`${track.title} ${track.shortTitle} ${track.tagline} ${track.description}`, 3);
      return {
        id: `track-${track.id}`,
        group: 'Tracks',
        title: track.title,
        subtitle: track.tagline,
        meta: `${track.lessons.length} lessons`,
        href: paths.track(track.id),
        icon: TYPE_ICON.track,
        score,
      };
    }).filter((item) => item.score > 0);

    const questions: (ResultItem & { score: number })[] = ALL_QUESTIONS.map((question) => {
      const score = matches(`${question.prompt} ${question.tags.join(' ')} ${question.answer}`, 2);
      return {
        id: `question-${question.id}`,
        group: 'Interview questions',
        title: excerpt(question.prompt, 95),
        subtitle: `${question.collection}${question.tags.length ? ` · ${question.tags.slice(0, 2).join(' · ')}` : ''}`,
        meta: question.origin === 'bank' ? 'Bank' : 'Lesson',
        href: paths.answer(question.id),
        icon: TYPE_ICON.question,
        score,
      };
    }).filter((item) => item.score > 0);

    const topics: (ResultItem & { score: number })[] = TOPICS.map((topic) => {
      const score = matches(`${topic.title} ${topic.category} ${topic.section ?? ''} ${topic.id}`, 1);
      return {
        id: `topic-${topic.id}`,
        group: 'Reference notes',
        title: topic.title,
        subtitle: `${topic.category}${topic.section ? ` · ${topic.section}` : ''}`,
        href: paths.reference(topic.id),
        icon: TYPE_ICON.topic,
        score,
      };
    }).filter((item) => item.score > 0);

    const sorted = (items: (ResultItem & { score: number })[]) => items.sort((a, b) => b.score - a.score);
    return [
      ...sorted(lessons).slice(0, 5),
      ...sorted(tracks).slice(0, 4),
      ...sorted(questions).slice(0, 5),
      ...sorted(topics).slice(0, 5),
    ];
  }, [query, quickActions]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      } else if (event.key === 'ArrowDown') {
        event.preventDefault();
        setActiveIndex((prev) => (results.length === 0 ? 0 : (prev + 1) % results.length));
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        setActiveIndex((prev) => (results.length === 0 ? 0 : (prev - 1 + results.length) % results.length));
      } else if (event.key === 'Enter' && results[activeIndex]) {
        event.preventDefault();
        const target = results[activeIndex];
        window.location.hash = target.href;
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, results, activeIndex, onClose]);

  if (!open) return null;

  const openResult = (item: ResultItem) => {
    window.location.hash = item.href;
    onClose();
  };

  let lastGroup = '';
  let renderedIndex = 0;
  const indexed = results.map((item, index) => ({ item, index }));

  return (
    <div className="palette-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="palette" role="dialog" aria-modal="true" aria-label="Search Signal">
        <div className="palette-search">
          <Search size={19} aria-hidden="true" />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search lessons, questions, notes…"
            aria-label="Search lessons, questions, and reference notes"
            aria-controls="palette-results"
            aria-activedescendant={results[activeIndex] ? `palette-${results[activeIndex].id}` : undefined}
            autoComplete="off"
            spellCheck={false}
          />
          <button type="button" className="palette-close" onClick={onClose} aria-label="Close search">
            <X size={17} />
          </button>
        </div>

        <div className="palette-results" id="palette-results" role="listbox" aria-label="Search results">
          {results.length === 0 && (
            <div className="palette-empty">
              <p className="palette-empty-title">No matches for “{query}”.</p>
              <p className="palette-empty-text">Try a concept (<em>sliding window</em>), a track (<em>system design</em>), or a question (<em>RAG</em>).</p>
            </div>
          )}
          {indexed.map(({ item, index }) => {
            const showHeading = item.group !== lastGroup;
            lastGroup = item.group;
            renderedIndex = index;
            const active = index === activeIndex;
            return (
              <React.Fragment key={item.id}>
                {showHeading && <p className="palette-group">{item.group}</p>}
                <button
                  type="button"
                  id={`palette-${item.id}`}
                  role="option"
                  aria-selected={active}
                  className={`palette-item${active ? ' is-active' : ''}`}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => openResult(item)}
                >
                  <span className="palette-item-icon">{item.icon}</span>
                  <span className="palette-item-body">
                    <span className="palette-item-title">{item.title}</span>
                    <span className="palette-item-sub">{item.subtitle}</span>
                  </span>
                  {item.meta && <span className="palette-item-meta">{item.meta}</span>}
                </button>
              </React.Fragment>
            );
          })}
          {renderedIndex === -1 && null}
        </div>

        <div className="palette-foot">
          <span className="palette-hint"><Kbd>↑</Kbd><Kbd>↓</Kbd> to move</span>
          <span className="palette-hint"><Kbd>↵</Kbd> to open</span>
          <span className="palette-hint"><Kbd>esc</Kbd> to close</span>
          <span className="palette-foot-brand"><CornerDownLeft size={13} aria-hidden="true" /> signal search</span>
        </div>
      </div>
    </div>
  );
};
