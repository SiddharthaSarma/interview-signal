import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Clock3,
  FileText,
  Loader2,
  MessagesSquare,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import { fetchTopicContent } from '../data/topics';
import { MarkdownViewer } from '../components/MarkdownViewer';
import { NewsFeedInteractive } from '../components/NewsFeedInteractive';
import { useTheme } from './theme';
import {
  findTopicByMarkdownPath,
  getBankQuestionsForTopic,
  getLessonsForTopic,
  getTopicById,
  getTrackById,
  isStudioTopic,
} from './content';
import { navigate, paths } from './router';
import { TopicPathStrip } from './TopicPathStrip';
import type { Category, TOCHeading, Topic } from '../types';
import type { Tone } from './types';

interface ArchivePageProps {
  topicId: string;
}

/** Topics whose original note ships with an interactive feed embed. */
const NEWS_FEED_TOPIC_IDS = ['newsfeed', 'hld-design-news-feed', 'hld-design-instagram'];

/** Tone used by the studio strip when a topic has no lesson to borrow from. */
const CATEGORY_TONE: Record<Category, Tone> = {
  Basics: 'gold',
  DSA: 'orange',
  LLD: 'gold',
  Frontend: 'rose',
  HLD: 'blue',
  AI: 'violet',
  Career: 'gold',
};

const isTableOfContentsHeading = (heading: TOCHeading): boolean => /^table of contents$/i.test(heading.text.trim());

export const ArchivePage: React.FC<ArchivePageProps> = ({ topicId }) => {
  const { theme } = useTheme();
  const topic = getTopicById(topicId);
  const lessons = topic ? getLessonsForTopic(topic.id) : [];
  const bankQuestions = topic ? getBankQuestionsForTopic(topic.id) : [];
  const firstLesson = lessons[0];
  const firstTrack = firstLesson ? getTrackById(firstLesson.trackId) : undefined;
  const studioBacked = Boolean(topic && isStudioTopic(topic.id));

  const [content, setContent] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [headings, setHeadings] = useState<TOCHeading[]>([]);
  const [reloadKey, setReloadKey] = useState(0);
  const [feedViewMode, setFeedViewMode] = useState<'interactive' | 'notes'>('interactive');
  const [activeHeadingId, setActiveHeadingId] = useState('');
  const isNewsFeedTopic = Boolean(topic && NEWS_FEED_TOPIC_IDS.includes(topic.id));

  // Reset the news-feed view to the interactive embed whenever the note changes.
  useEffect(() => {
    setFeedViewMode(isNewsFeedTopic ? 'interactive' : 'notes');
  }, [isNewsFeedTopic, topicId]);

  // Load the restored original Markdown for the topic, with retry support.
  useEffect(() => {
    let cancelled = false;
    if (!topic) {
      setLoading(false);
      setError(null);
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
        setError(err instanceof Error ? err.message : 'Failed to load the full notes for this topic.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [topic, reloadKey]);

  // Every note is a fresh long read: start at the top.
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
    setActiveHeadingId('');
  }, [topicId]);

  const handleHeadings = useCallback((next: TOCHeading[]) => {
    setHeadings(next);
  }, []);

  // Internal `.md` links in the archive stay in the full-notes layer, even for
  // topics that also have a structured reference page.
  const handleNavigateTopicByPath = useCallback((path: string) => {
    const id = findTopicByMarkdownPath(path);
    if (id) navigate(paths.notes(id));
  }, []);

  const jumpToHeading = useCallback((id: string) => {
    const target = document.getElementById(id);
    if (!target) return;
    const reduceMotion =
      typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    target.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
    setActiveHeadingId(id);
  }, []);

  // h2 entries first; if a note has no h2s, fall back to its h3s. The duplicated
  // Markdown h1 is hidden in the slab, so it never belongs in the TOC.
  const tocEntries = useMemo(() => {
    const h2s = headings.filter((heading) => heading.level === 2 && !isTableOfContentsHeading(heading));
    if (h2s.length > 0) return h2s;
    return headings.filter((heading) => heading.level === 3 && !isTableOfContentsHeading(heading));
  }, [headings]);

  const interactiveFeedActive = isNewsFeedTopic && feedViewMode === 'interactive';
  const showToc = tocEntries.length > 1 && !interactiveFeedActive;

  // Scroll-spy for the desktop TOC: highlight the section currently being read.
  useEffect(() => {
    if (!showToc) return;
    const update = () => {
      const threshold = 140;
      let current = tocEntries[0]?.id ?? '';
      for (const entry of tocEntries) {
        const el = document.getElementById(entry.id);
        if (el && el.getBoundingClientRect().top <= threshold) current = entry.id;
      }
      setActiveHeadingId(current);
    };
    update();
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, [showToc, tocEntries, content, feedViewMode]);

  if (!topic) {
    return (
      <div className="page not-found-page archive-not-found">
        <a className="back-link" href={`#${paths.library}`}>
          <ArrowLeft size={15} aria-hidden="true" /> Reference library
        </a>
        <h1 className="display">That note isn&apos;t on the shelf.</h1>
        <p className="lede">
          {topicId ? (
            <>
              There is no full note or reference entry under “{topicId}”. It may have moved — search the library or head
              back to the guided tracks.
            </>
          ) : (
            <>That note may have moved — search the library or head back to the guided tracks.</>
          )}
        </p>
        <div className="not-found-actions">
          <a className="btn btn-ink" href={`#${paths.library}`}>
            Browse the library <ArrowRight size={16} aria-hidden="true" />
          </a>
          <a className="btn btn-outline" href={`#${paths.learn}`}>
            Open learning tracks
          </a>
        </div>
      </div>
    );
  }

  const resolvedTopic: Topic = topic;
  const stripTone: Tone = firstTrack?.tone ?? CATEGORY_TONE[topic.category];
  const lessonWord = lessons.length === 1 ? 'one guided studio lesson' : `${lessons.length} guided studio lessons`;
  const trackTitle = firstTrack?.title ?? 'a learning track';

  return (
    <div className="page archive-page">
      <a className="back-link" href={`#${paths.library}`}>
        <ArrowLeft size={15} aria-hidden="true" /> Reference library
      </a>

      <header className="archive-head page-enter">
        <div className="archive-head-copy">
          <p className="eyebrow">
            <span className="eyebrow-dot" aria-hidden="true" />
            Full notes · {topic.category}
            {topic.section ? ` · ${topic.section}` : ''}
          </p>
          <h1 className="display archive-title">{topic.title}</h1>
          <p className="archive-sub">
            {studioBacked
              ? 'The original deep-dive note, restored alongside the studio — diagrams, code, tables and Q&A in one long read.'
              : 'The original deep-dive note — diagrams, code, tables and Q&A in one long read, preserved here in full outside the structured studio shelf.'}
          </p>
        </div>
        {topic.badge && <span className="archive-badge">{topic.badge}</span>}
      </header>

      <TopicPathStrip topicId={topic.id} tone={stripTone} linkMode="notes" />

      {lessons.length > 0 ? (
        <section
          className={`archive-strip archive-strip--guided tone-${stripTone}`}
          aria-label="Guided lessons and structured reference for this topic"
        >
          <div className="archive-strip-head">
            <span className="archive-strip-icon" aria-hidden="true">
              <Sparkles size={18} />
            </span>
            <div>
              <p className="eyebrow">Prefer the guided version?</p>
              <p className="archive-strip-text">
                This original note also powers {lessonWord} in <strong>{trackTitle}</strong>, with a structured reference
                built from the studio content. Take the guided pass first, or read the full note below.
              </p>
            </div>
          </div>
          <div className="archive-strip-links">
            {lessons.map((lesson) => (
              <a key={lesson.id} className="archive-lesson-link" href={`#${paths.lesson(lesson.id)}`}>
                <span className="archive-lesson-link-main">
                  <BookOpen size={15} aria-hidden="true" />
                  <span>
                    <span className="archive-lesson-link-title">{lesson.title}</span>
                    <span className="archive-lesson-link-meta">
                      {lesson.minutes} min · {lesson.level} · {lesson.check.length} checks
                    </span>
                  </span>
                </span>
                <ArrowRight size={16} aria-hidden="true" />
              </a>
            ))}
            <a
              className="archive-lesson-link archive-lesson-link--reference"
              href={`#${paths.reference(topic.id)}`}
            >
              <span className="archive-lesson-link-main">
                <FileText size={15} aria-hidden="true" />
                <span>
                  <span className="archive-lesson-link-title">Structured reference</span>
                  <span className="archive-lesson-link-meta">Lessons, checks and prompts in one read</span>
                </span>
              </span>
              <ArrowRight size={16} aria-hidden="true" />
            </a>
          </div>
        </section>
      ) : bankQuestions.length > 0 ? (
        <section
          className={`archive-strip archive-strip--bank tone-${stripTone}`}
          aria-label="Structured reference and question bank for this topic"
        >
          <div className="archive-strip-head">
            <span className="archive-strip-icon" aria-hidden="true">
              <MessagesSquare size={18} />
            </span>
            <div>
              <p className="eyebrow">Prefer the structured version?</p>
              <p className="archive-strip-text">
                This topic also has a structured reference built from{' '}
                <strong>{bankQuestions.length} interview questions</strong> in the AI question bank — model answers,
                follow-ups and red flags, grouped by section. The original full note is below.
              </p>
            </div>
          </div>
          <div className="archive-strip-actions">
            <a className="btn btn-signal" href={`#${paths.reference(topic.id)}`}>
              Open structured reference <ArrowRight size={15} aria-hidden="true" />
            </a>
            <a className="btn btn-outline" href={`#${paths.answer()}`}>
              Rehearse in the Answer lab
            </a>
            <a className="btn btn-outline" href={`#${paths.practice}`}>
              Open Practice
            </a>
          </div>
        </section>
      ) : (
        <p className="archive-only-note">
          <FileText size={14} aria-hidden="true" />
          <span>
            No structured studio reference for this topic yet — the original full notes are below. The path strip above
            shows where it sits in the sequence and what practice pack is planned; the{' '}
            <a href={`#${paths.library}`}>structured shelf</a> and <a href={`#${paths.learn}`}>guided tracks</a> cover the
            studio-backed topics.
          </span>
        </p>
      )}

      {/* Restored legacy dark reading slab: original MarkdownViewer + deep-dive styling */}
      <section className="reader-archive" data-theme="midnight" aria-label={`Full notes for ${topic.title}`}>
        <div className="reader-toolbar">
          <div className="reader-toolbar-left">
            <span className="reader-toolbar-pill">
              <FileText size={13} aria-hidden="true" /> Full notes
            </span>
            <span className="reader-toolbar-title">{topic.title}</span>
          </div>
          <div className="reader-toolbar-right">
            <span className="reader-toolbar-meta">
              <Clock3 size={13} aria-hidden="true" /> Long read · original notes
            </span>
            {studioBacked && (
              <a className="reader-toolbar-link" href={`#${paths.reference(topic.id)}`}>
                Structured reference <ArrowUpRight size={14} aria-hidden="true" />
              </a>
            )}
          </div>
        </div>

        {loading && (
          <div className="reader-state" role="status" aria-live="polite">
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
          <div className="reader-feedbar">
            <div className="reader-feed-toggle" role="group" aria-label="News feed view">
              <button
                type="button"
                onClick={() => setFeedViewMode('interactive')}
                aria-pressed={feedViewMode === 'interactive'}
                className={`reader-feed-tab${feedViewMode === 'interactive' ? ' is-active' : ''}`}
              >
                <Sparkles size={14} aria-hidden="true" />
                Interactive Feed &amp; Image Uploader
              </button>
              <button
                type="button"
                onClick={() => setFeedViewMode('notes')}
                aria-pressed={feedViewMode === 'notes'}
                className={`reader-feed-tab${feedViewMode === 'notes' ? ' is-active' : ''}`}
              >
                <BookOpen size={14} aria-hidden="true" />
                System Design Notes &amp; Calculations
              </button>
            </div>
            <span className="reader-feed-note">
              <span className="reader-feed-note-dot" aria-hidden="true" />
              Direct-to-S3 Upload Simulator
            </span>
          </div>
        )}

        {!loading && !error && (
          interactiveFeedActive ? (
            <div className="reader-grid">
              <div className="reader-content reader-newsfeed">
                <NewsFeedInteractive />
              </div>
            </div>
          ) : content ? (
            <div className="reader-grid">
              <div className="reader-content">
                <MarkdownViewer
                  key={theme}
                  content={content}
                  topic={resolvedTopic}
                  currentTheme={theme}
                  onHeadingsExtracted={handleHeadings}
                  onNavigateTopicByPath={handleNavigateTopicByPath}
                />
              </div>
              {showToc && (
                <aside className="reader-toc" aria-label="On this page">
                  <p className="reader-toc-label">On this page</p>
                  <nav className="reader-toc-nav" aria-label="Full notes sections">
                    {tocEntries.map((heading, index) => (
                      <button
                        key={`${heading.id}-${index}`}
                        type="button"
                        className={`reader-toc-link${heading.level === 3 ? ' is-sub' : ''}${
                          activeHeadingId === heading.id ? ' is-active' : ''
                        }`}
                        onClick={() => jumpToHeading(heading.id)}
                        aria-label={`Jump to ${heading.text}`}
                        aria-current={activeHeadingId === heading.id ? 'location' : undefined}
                      >
                        {heading.text}
                      </button>
                    ))}
                  </nav>
                </aside>
              )}
            </div>
          ) : (
            <div className="reader-state">
              <AlertCircle size={28} aria-hidden="true" />
              <h2>This note is empty.</h2>
              <p>The source file loaded, but it has no content to read.</p>
              <button type="button" className="btn btn-cream" onClick={() => setReloadKey((prev) => prev + 1)}>
                <RefreshCw size={15} aria-hidden="true" /> Reload the note
              </button>
            </div>
          )
        )}
      </section>

      <footer className="archive-foot" aria-label="Reference library and guided tracks">
        <a className="text-link" href={`#${paths.library}`}>
          <ArrowLeft size={15} aria-hidden="true" /> All reference topics
        </a>
        <div className="archive-foot-links">
          {studioBacked && (
            <a className="text-link" href={`#${paths.reference(topic.id)}`}>
              Structured reference <ArrowRight size={15} aria-hidden="true" />
            </a>
          )}
          <a className="text-link" href={`#${paths.learn}`}>
            Guided learning tracks <ArrowRight size={15} aria-hidden="true" />
          </a>
        </div>
      </footer>
    </div>
  );
};
