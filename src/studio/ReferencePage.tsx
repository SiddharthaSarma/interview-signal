import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Clock3,
  FileText,
  Loader2,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import { TOPICS, fetchTopicContent } from '../data/topics';
import { MarkdownViewer } from '../components/MarkdownViewer';
import { NewsFeedInteractive } from '../components/NewsFeedInteractive';
import { findTopicByMarkdownPath, getLessonsForTopic, getTrackById } from './content';
import { navigate, paths } from './router';
import type { TOCHeading, Topic } from '../types';

interface ReferencePageProps {
  topicId: string;
}

const NEWS_FEED_TOPIC_IDS = ['newsfeed', 'hld-design-news-feed', 'hld-design-instagram'];

export const ReferencePage: React.FC<ReferencePageProps> = ({ topicId }) => {
  const topic = TOPICS.find((candidate) => candidate.id === topicId);
  const lessons = topic ? getLessonsForTopic(topic.id) : [];
  const firstLesson = lessons[0];
  const firstTrack = firstLesson ? getTrackById(firstLesson.trackId) : undefined;

  const [content, setContent] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [headings, setHeadings] = useState<TOCHeading[]>([]);
  const [reloadKey, setReloadKey] = useState(0);
  const [feedViewMode, setFeedViewMode] = useState<'interactive' | 'notes'>('interactive');
  const isNewsFeedTopic = Boolean(topic && NEWS_FEED_TOPIC_IDS.includes(topic.id));

  useEffect(() => {
    setFeedViewMode(isNewsFeedTopic ? 'interactive' : 'notes');
  }, [isNewsFeedTopic, topicId]);

  useEffect(() => {
    let cancelled = false;
    if (!topic) {
      setLoading(false);
      setError('This reference note could not be found.');
      return;
    }
    setLoading(true);
    setError(null);
    setHeadings([]);
    setContent('');
    fetchTopicContent(topic)
      .then((text) => {
        if (cancelled) return;
        setContent(text);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Failed to load this reference note.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [topic, reloadKey]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [topicId]);

  const handleHeadings = useCallback((next: TOCHeading[]) => {
    setHeadings(next);
  }, []);

  const handleNavigateTopicByPath = useCallback((path: string) => {
    const id = findTopicByMarkdownPath(path);
    if (id) navigate(paths.reference(id));
  }, []);

  if (!topic) {
    return (
      <div className="page not-found-page">
        <a className="back-link" href={`#${paths.library}`}>
          <ArrowLeft size={15} aria-hidden="true" /> Reference library
        </a>
        <h1 className="display">That note isn&apos;t on the shelf.</h1>
        <p className="lede">It may have moved. Search the library or go back to the guided tracks.</p>
        <div className="not-found-actions">
          <a className="btn btn-ink" href={`#${paths.library}`}>Browse the library <ArrowRight size={16} aria-hidden="true" /></a>
          <a className="btn btn-outline" href={`#${paths.learn}`}>Open learning tracks</a>
        </div>
      </div>
    );
  }

  const toc = headings.filter((heading) => heading.level === 2 && !/^table of contents$/i.test(heading.text));
  const fallbackToc = toc.length > 0 ? toc : headings.filter((heading) => heading.level <= 3 && !/^table of contents$/i.test(heading.text));

  const jumpToHeading = (id: string) => {
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="page reference-page">
      <a className="back-link" href={`#${paths.library}`}>
        <ArrowLeft size={15} aria-hidden="true" /> Reference library
      </a>

      <header className="reference-head page-enter">
        <div className="reference-head-copy">
          <p className="eyebrow">
            <span className="eyebrow-dot" aria-hidden="true" />
            Reference note · {topic.category}
            {topic.section ? ` · ${topic.section}` : ''}
          </p>
          <h1 className="display reference-title">{topic.title}</h1>
          <p className="reference-sub">
            The full deep-dive notes behind the studio. Read it for depth, look up a specific mechanism, or bring a question back to a guided lesson.
          </p>
        </div>
        {topic.badge && <span className="reference-badge">{topic.badge}</span>}
      </header>

      {lessons.length > 0 ? (
        <section className={`reference-studio tone-${firstTrack?.tone ?? 'orange'}`} aria-label="Guided lessons for this topic">
          <div className="reference-studio-head">
            <span className="reference-studio-icon" aria-hidden="true"><Sparkles size={18} /></span>
            <div>
              <p className="eyebrow">The guided version</p>
              <p className="reference-studio-text">
                This note powers {lessons.length === 1 ? 'one studio lesson' : `${lessons.length} studio lessons`} in <strong>{firstTrack?.title ?? 'a learning track'}</strong> — with a mental model, checks, flashcards and the interview lens.
              </p>
            </div>
          </div>
          <div className="reference-studio-links">
            {lessons.map((lesson) => (
              <a key={lesson.id} className="reference-lesson-link" href={`#${paths.lesson(lesson.id)}`}>
                <span className="reference-lesson-link-main">
                  <BookOpen size={15} aria-hidden="true" />
                  <span>
                    <span className="reference-lesson-link-title">{lesson.title}</span>
                    <span className="reference-lesson-link-meta">{lesson.minutes} min · {lesson.level} · {lesson.check.length} checks</span>
                  </span>
                </span>
                <ArrowRight size={16} aria-hidden="true" />
              </a>
            ))}
          </div>
        </section>
      ) : (
        <p className="reference-only-note">
          <FileText size={14} aria-hidden="true" /> This note is reference-only for now — a guided lesson for it is on the roadmap. Use the note to go deep, then practice with <a href={`#${paths.practice}`}>recall or interview prompts</a>.
        </p>
      )}

      {/* Dark reading slab: reuses the original MarkdownViewer & deep-dive styling */}
      <div className="reader-archive" data-theme="midnight">
        <div className="reader-toolbar">
          <div className="reader-toolbar-left">
            <span className="reader-toolbar-pill"><FileText size={13} aria-hidden="true" /> Deep dive</span>
            <span className="reader-toolbar-title">{topic.title}</span>
          </div>
          <div className="reader-toolbar-right">
            <span className="reader-toolbar-meta"><Clock3 size={13} aria-hidden="true" /> Long read · reference notes</span>
            {firstLesson && (
              <a className="reader-toolbar-link" href={`#${paths.lesson(firstLesson.id)}`}>
                Open studio lesson <ArrowUpRight size={14} aria-hidden="true" />
              </a>
            )}
          </div>
        </div>

        {loading && (
          <div className="reader-state" role="status">
            <Loader2 size={26} className="reader-spinner" aria-hidden="true" />
            <p>Opening the full notes for {topic.title}…</p>
          </div>
        )}

        {!loading && error && (
          <div className="reader-state reader-state--error" role="alert">
            <AlertCircle size={28} aria-hidden="true" />
            <h2>We couldn&apos;t open this note.</h2>
            <p>{error}</p>
            <button type="button" className="btn btn-cream" onClick={() => setReloadKey((prev) => prev + 1)}>
              <RefreshCw size={15} aria-hidden="true" /> Try again
            </button>
          </div>
        )}

        {!loading && !error && isNewsFeedTopic && (
          <div className="flex flex-col gap-3 px-6 pt-5 sm:flex-row sm:items-center sm:justify-between">
            <div
              className="inline-flex items-center gap-1 rounded-xl bg-[var(--bg-tertiary)]/70 p-1"
              role="group"
              aria-label="News feed view"
            >
              <button
                type="button"
                onClick={() => setFeedViewMode('interactive')}
                aria-pressed={feedViewMode === 'interactive'}
                className={`inline-flex cursor-pointer items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all ${
                  feedViewMode === 'interactive'
                    ? 'bg-[var(--accent)] font-bold text-[var(--bg-primary)] shadow-sm'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Sparkles size={14} aria-hidden="true" />
                Interactive Feed &amp; Image Uploader
              </button>
              <button
                type="button"
                onClick={() => setFeedViewMode('notes')}
                aria-pressed={feedViewMode === 'notes'}
                className={`inline-flex cursor-pointer items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all ${
                  feedViewMode === 'notes'
                    ? 'bg-[var(--accent)] font-bold text-[var(--bg-primary)] shadow-sm'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <BookOpen size={14} aria-hidden="true" />
                System Design Notes &amp; Calculations
              </button>
            </div>
            <span className="flex items-center gap-2 px-2 font-mono text-[11px] text-[var(--text-muted)]">
              <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400" />
              Direct-to-S3 Upload Simulator
            </span>
          </div>
        )}

        {!loading && !error && (
          isNewsFeedTopic && feedViewMode === 'interactive' ? (
            <div className="reader-grid">
              <div className="reader-content reader-newsfeed">
                <NewsFeedInteractive />
              </div>
            </div>
          ) : content && (
            <div className="reader-grid">
              <div className="reader-content">
                <MarkdownViewer
                  content={content}
                  topic={topic as Topic}
                  currentTheme="midnight"
                  onHeadingsExtracted={handleHeadings}
                  onNavigateTopicByPath={handleNavigateTopicByPath}
                />
              </div>
              {fallbackToc.length > 1 && (
                <aside className="reader-toc" aria-label="On this page">
                  <p className="reader-toc-label">On this page</p>
                  <nav className="reader-toc-nav">
                    {fallbackToc.map((heading, index) => (
                      <button
                        key={`${heading.id}-${index}`}
                        type="button"
                        className={`reader-toc-link${heading.level === 3 ? ' is-sub' : ''}`}
                        onClick={() => jumpToHeading(heading.id)}
                      >
                        {heading.text}
                      </button>
                    ))}
                  </nav>
                </aside>
              )}
            </div>
          )
        )}
      </div>

      <footer className="reference-foot">
        <a className="text-link" href={`#${paths.library}`}>
          <ArrowLeft size={15} aria-hidden="true" /> All reference notes
        </a>
        <a className="text-link" href={`#${paths.learn}`}>
          Guided learning tracks <ArrowRight size={15} aria-hidden="true" />
        </a>
      </footer>
    </div>
  );
};
