import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  ChevronRight,
  Flame,
  Home,
  Library,
  Menu,
  MessagesSquare,
  Moon,
  RotateCcw,
  Search,
  Sun,
  X,
} from 'lucide-react';
import { TRACKS, getLessonById, getTopicById, getTrackById } from './content';
import { getStreak, getTrackReadiness, useProgress } from './progress';
import { useTheme } from './theme';
import type { Route } from './router';
import { paths } from './router';
import { trackIcon } from './icons';
import { Kbd, readableDate } from './ui';

interface ShellProps {
  route: Route;
  onOpenSearch: () => void;
  children: React.ReactNode;
}

type NavKey = 'today' | 'learn' | 'practice' | 'interview' | 'progress' | 'library';

const PRIMARY_NAV: { key: NavKey; label: string; path: string; icon: typeof Home }[] = [
  { key: 'today', label: 'Today', path: paths.today, icon: Home },
  { key: 'learn', label: 'Learn', path: paths.learn, icon: BookOpen },
  { key: 'practice', label: 'Practice', path: paths.practice, icon: RotateCcw },
  { key: 'interview', label: 'Interview', path: paths.interview, icon: MessagesSquare },
  { key: 'progress', label: 'Progress', path: paths.progress, icon: BarChart3 },
];

const MOBILE_NAV: { key: NavKey; label: string; path: string; icon: typeof Home }[] = [
  ...PRIMARY_NAV,
  { key: 'library', label: 'Library', path: paths.library, icon: Library },
];

function activeNav(route: Route): NavKey | null {
  switch (route.page) {
    case 'today':
      return 'today';
    case 'learn':
    case 'track':
    case 'lesson':
      return 'learn';
    case 'practice':
    case 'recall':
    case 'answer':
      return 'practice';
    case 'interview':
      return 'interview';
    case 'progress':
      return 'progress';
    case 'library':
    case 'reference':
    case 'notes':
      return 'library';
    case 'map':
      return 'learn';
    default:
      return null;
  }
}

function contextForRoute(route: Route): { section: string; title: string } {
  switch (route.page) {
    case 'today':
      return { section: 'Studio', title: readableDate() };
    case 'learn':
      return { section: 'Learn', title: 'All tracks' };
    case 'track': {
      const track = getTrackById(route.trackId);
      return { section: 'Learn', title: track?.title ?? 'Track' };
    }
    case 'lesson': {
      const lesson = getLessonById(route.lessonId);
      return { section: lesson?.trackTitle ?? 'Learn', title: lesson?.title ?? 'Lesson' };
    }
    case 'practice':
      return { section: 'Practice', title: 'The gym' };
    case 'recall':
      return { section: 'Practice', title: 'Recall' };
    case 'answer':
      return { section: 'Practice', title: 'Answer lab' };
    case 'interview':
      return { section: 'Interview', title: route.live ? 'Mock in progress' : 'Mock room' };
    case 'progress':
      return { section: 'Progress', title: 'Your signal' };
    case 'library':
      return { section: 'Library', title: 'Reference library' };
    case 'map':
      return { section: 'Learn', title: route.discipline ? `${route.discipline} map` : 'The learning map' };
    case 'reference': {
      const topic = getTopicById(route.topicId);
      return { section: 'Library', title: topic?.title ?? 'Reference' };
    }
    case 'notes': {
      const topic = getTopicById(route.topicId);
      return { section: 'Library', title: topic?.title ?? 'Full notes' };
    }
    default:
      return { section: 'Studio', title: '' };
  }
}

/**
 * The skip link must not write `#main-content` into the location hash: the
 * hash router would parse that raw hash as a topic and bounce to Today.
 * Move focus and scroll directly instead.
 */
function skipToMainContent(event: React.MouseEvent<HTMLAnchorElement>) {
  event.preventDefault();
  const main = document.getElementById('main-content');
  if (!main) return;
  main.scrollIntoView({ block: 'start' });
  main.focus({ preventScroll: true });
}

export const Shell: React.FC<ShellProps> = ({ route, onOpenSearch, children }) => {
  const { state } = useProgress();
  const { theme, toggleTheme } = useTheme();
  const [railOpen, setRailOpen] = useState(false);
  const navActive = activeNav(route);
  const context = contextForRoute(route);
  const streak = getStreak(state);

  useEffect(() => {
    setRailOpen(false);
  }, [route.page, route.page === 'track' ? route.trackId : route.page === 'lesson' ? route.lessonId : route.page === 'reference' || route.page === 'notes' ? route.topicId : '']);

  useEffect(() => {
    if (!railOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setRailOpen(false);
    };
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [railOpen]);

  const lessonTrackId = route.page === 'lesson' ? getLessonById(route.lessonId)?.trackId : undefined;

  const railContent = useMemo(
    () => (
      <>
        <div className="rail-head">
          <div className="rail-brand-row">
            <a className="rail-brand" href={`#${paths.today}`} aria-label="Signal — Today">
              signal<span className="brand-dot">.</span>
            </a>
            <button type="button" className="rail-close" onClick={() => setRailOpen(false)} aria-label="Close navigation">
              <X size={18} />
            </button>
          </div>
          <p className="rail-tagline">Interview studio</p>
        </div>

        <nav className="rail-nav" aria-label="Studio">
          <p className="rail-label">Your studio</p>
          <ul className="rail-nav-list">
            {PRIMARY_NAV.map((item) => {
              const Icon = item.icon;
              const active = navActive === item.key;
              return (
                <li key={item.key}>
                  <a
                    className={`rail-link${active ? ' is-active' : ''}`}
                    href={`#${item.path}`}
                    aria-current={active ? 'page' : undefined}
                    onClick={() => setRailOpen(false)}
                  >
                    <Icon size={17} strokeWidth={1.8} aria-hidden="true" />
                    <span>{item.label}</span>
                    {item.key === 'interview' && <span className="rail-soft-tag">Mock</span>}
                  </a>
                </li>
              );
            })}
          </ul>
        </nav>

        <nav className="rail-nav rail-tracks" aria-label="Learning tracks">
          <p className="rail-label">Learning tracks</p>
          <ul className="rail-nav-list">
            {TRACKS.map((track) => {
              const Icon = trackIcon(track.icon);
              const active = (route.page === 'track' && route.trackId === track.id) || lessonTrackId === track.id;
              const done = track.lessons.filter((lesson) => Boolean(state.completedLessons[lesson.id])).length;
              return (
                <li key={track.id}>
                  <a
                    className={`rail-track tone-${track.tone}${active ? ' is-active' : ''}`}
                    href={`#${paths.track(track.id)}`}
                    aria-current={active ? 'page' : undefined}
                    onClick={() => setRailOpen(false)}
                  >
                    <span className="rail-track-dot" aria-hidden="true" />
                    <Icon size={15} strokeWidth={1.8} aria-hidden="true" />
                    <span className="rail-track-title">{track.title}</span>
                    <span className="rail-track-count" aria-label={`${done} of ${track.lessons.length} lessons complete`}>
                      {done}/{track.lessons.length}
                    </span>
                  </a>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="rail-foot">
          <a
            className={`rail-link rail-library${navActive === 'library' ? ' is-active' : ''}`}
            href={`#${paths.library}`}
            aria-current={navActive === 'library' ? 'page' : undefined}
            onClick={() => setRailOpen(false)}
          >
            <Library size={17} strokeWidth={1.8} aria-hidden="true" />
            <span>Reference library</span>
          </a>
          <button type="button" className="theme-toggle" onClick={toggleTheme} aria-label={`Switch to ${theme === 'day' ? 'night' : 'day'} mode`}>
            {theme === 'day' ? <Moon size={16} aria-hidden="true" /> : <Sun size={16} aria-hidden="true" />}
            <span>{theme === 'day' ? 'Night mode' : 'Day mode'}</span>
            <span className="theme-toggle-dot" aria-hidden="true" />
          </button>
          <p className="rail-note">Learn it. Say it. Own it.</p>
        </div>
      </>
    ),
    [route.page, route.page === 'track' ? route.trackId : '', route.page === 'lesson' ? lessonTrackId : '', lessonTrackId, navActive, state.completedLessons, theme, toggleTheme]
  );

  return (
    <div className={`app-shell mode-${theme}`}>
      <a className="skip-link" href="#main-content" onClick={skipToMainContent}>
        Skip to content
      </a>

      {/* Desktop rail / mobile drawer */}
      {railOpen && <div className="rail-backdrop" onClick={() => setRailOpen(false)} aria-hidden="true" />}
      <aside className={`rail${railOpen ? ' is-open' : ''}`} aria-label="Signal navigation">
        {railContent}
      </aside>

      <div className="app-main">
        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="icon-btn topbar-menu"
              onClick={() => setRailOpen(true)}
              aria-label="Open navigation"
              aria-expanded={railOpen}
            >
              <Menu size={20} />
            </button>
            <div className="topbar-context" aria-label="Current location">
              <span className="topbar-section">{context.section}</span>
              <ChevronRight size={13} aria-hidden="true" />
              <span className="topbar-current">{context.title}</span>
            </div>
          </div>

          <div className="topbar-actions">
            <button type="button" className="search-trigger" onClick={onOpenSearch} aria-label="Search lessons, questions, and reference topics">
              <Search size={15} aria-hidden="true" />
              <span className="search-trigger-text">Search lessons, questions…</span>
              <span className="search-trigger-kbd">
                <Kbd>⌘</Kbd>
                <Kbd>K</Kbd>
              </span>
            </button>
            <a
              className={`streak-pill${streak > 0 ? ' has-streak' : ''}`}
              href={`#${paths.progress}`}
              title={streak > 0 ? `${streak}-day streak` : 'Your streak starts with one rep today'}
              aria-label={streak > 0 ? `${streak}-day learning streak` : 'No learning streak yet — start today'}
            >
              <Flame size={15} aria-hidden="true" />
              <span className="streak-pill-text">{streak > 0 ? `${streak} day${streak === 1 ? '' : 's'}` : 'Start streak'}</span>
            </a>
            <button
              type="button"
              className="icon-btn topbar-theme"
              onClick={toggleTheme}
              aria-label={`Switch to ${theme === 'day' ? 'night' : 'day'} mode`}
              title={`Switch to ${theme === 'day' ? 'night' : 'day'} mode`}
            >
              {theme === 'day' ? <Moon size={17} /> : <Sun size={17} />}
            </button>
          </div>
        </header>

        <main id="main-content" className="page-wrap" tabIndex={-1}>
          {children}
        </main>
      </div>

      {/* Mobile bottom tab bar */}
      <nav className="bottom-nav" aria-label="Quick navigation">
        {MOBILE_NAV.map((item) => {
          const Icon = item.icon;
          const active = navActive === item.key;
          return (
            <a
              key={item.key}
              className={`bottom-nav-link${active ? ' is-active' : ''}`}
              href={`#${item.path}`}
              aria-current={active ? 'page' : undefined}
            >
              <Icon size={19} strokeWidth={active ? 2.1 : 1.7} aria-hidden="true" />
              <span>{item.label}</span>
            </a>
          );
        })}
      </nav>
    </div>
  );
};
