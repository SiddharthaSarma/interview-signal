import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ProgressProvider, useProgress } from './progress';
import { ThemeProvider } from './theme';
import { Shell } from './Shell';
import { SearchPalette } from './SearchPalette';
import { TodayPage } from './TodayPage';
import { LearnPage } from './LearnPage';
import { TrackPage } from './TrackPage';
import { LessonPage } from './LessonPage';
import { PracticePage } from './PracticePage';
import { RecallPage } from './RecallPage';
import { AnswerPage } from './AnswerPage';
import { InterviewPage } from './InterviewPage';
import { MockSession } from './MockSession';
import { ProgressPage } from './ProgressPage';
import { LibraryPage } from './LibraryPage';
import { MapPage } from './MapPage';
import { ReferencePage } from './ReferencePage';
import { ArchivePage } from './ArchivePage';
import { isStudioTopic } from './content';
import { createMock, type ActiveMock } from './mock';
import { paths, useRoute } from './router';
import type { MockMode } from './types';

const StudioContent: React.FC = () => {
  const route = useRoute();
  const { state } = useProgress();
  const [searchOpen, setSearchOpen] = useState(false);
  const [activeMock, setActiveMock] = useState<ActiveMock | null>(null);

  const routeKey = useMemo(() => {
    switch (route.page) {
      case 'track':
        return `track:${route.trackId}`;
      case 'lesson':
        return `lesson:${route.lessonId}`;
      case 'recall':
        return `recall:${route.trackId ?? 'all'}`;
      case 'answer':
        return `answer:${route.questionId ?? ''}:${route.trackId ?? ''}`;
      case 'reference':
        return `reference:${route.topicId}`;
      case 'notes':
        return `notes:${route.topicId}`;
      case 'map':
        return `map:${route.discipline ?? 'all'}`;
      case 'interview':
        return `interview:${route.live ? 'live' : 'setup'}`;
      default:
        return route.page;
    }
  }, [route]);

  // Scroll to the top on navigation, and keep the mock draft only while its route is live.
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [routeKey]);

  const liveMock = route.page === 'interview' && route.live;
  const wasLiveMock = useRef(false);
  useEffect(() => {
    // Clear the in-memory round only after we have actually left a live mock.
    // (Clearing whenever liveMock is false would race with startMock's navigation.)
    if (wasLiveMock.current && !liveMock) setActiveMock(null);
    wasLiveMock.current = liveMock;
  }, [liveMock]);

  useEffect(() => {
    if (liveMock && !activeMock) {
      // A refreshed mock URL has no in-memory round to resume; return to setup.
      window.location.hash = paths.interview;
    }
  }, [liveMock, activeMock]);

  // Global search shortcut.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Page title reflects where the learner is.
  useEffect(() => {
    const names: Record<string, string> = {
      today: 'Today',
      learn: 'Learn',
      track: 'Track',
      lesson: 'Lesson',
      practice: 'Practice',
      recall: 'Recall',
      answer: 'Answer lab',
      interview: 'Mock room',
      progress: 'Progress',
      library: 'Reference library',
      map: 'Learning map',
      reference: 'Reference',
      notes: 'Full notes',
    };
    document.title = `${names[route.page] ?? 'Studio'} · Signal`;
  }, [route.page]);

  const startMock = (trackId: string, mode: MockMode) => {
    const next = createMock(trackId, mode);
    if (!next) return;
    setActiveMock(next);
    window.location.hash = paths.interviewSession;
  };

  let page: React.ReactNode;
  switch (route.page) {
    case 'today':
      page = <TodayPage />;
      break;
    case 'learn':
      page = <LearnPage />;
      break;
    case 'track':
      page = <TrackPage trackId={route.trackId} />;
      break;
    case 'lesson':
      page = <LessonPage lessonId={route.lessonId} />;
      break;
    case 'practice':
      page = <PracticePage />;
      break;
    case 'recall':
      page = <RecallPage key={routeKey} trackId={route.trackId} />;
      break;
    case 'answer':
      page = <AnswerPage key={routeKey} questionId={route.questionId} trackId={route.trackId} />;
      break;
    case 'interview':
      page = liveMock && activeMock ? (
        <MockSession key={activeMock.startedAt} mock={activeMock} />
      ) : (
        <InterviewPage onStart={startMock} />
      );
      break;
    case 'progress':
      page = <ProgressPage />;
      break;
    case 'library':
      page = <LibraryPage />;
      break;
    case 'map':
      page = <MapPage key={routeKey} initialDiscipline={route.discipline} />;
      break;
    case 'reference':
      // Studio-backed topics keep the structured reference; archive-only topics
      // (and unknown ids) open the full-notes reader, which has its own not-found state.
      page = isStudioTopic(route.topicId) ? (
        <ReferencePage topicId={route.topicId} />
      ) : (
        <ArchivePage topicId={route.topicId} />
      );
      break;
    case 'notes':
      // The full-notes layer works for every topic, including the 20 studio-backed ones.
      page = <ArchivePage topicId={route.topicId} />;
      break;
    default:
      page = <TodayPage />;
  }

  // Read state here so the active track choice is reflected in the shell when it changes.
  void state.activeTrackId;

  return (
    <>
      <Shell route={route} onOpenSearch={() => setSearchOpen(true)}>
        {page}
      </Shell>
      <SearchPalette open={searchOpen} onClose={() => setSearchOpen(false)} />
    </>
  );
};

export const StudioApp: React.FC = () => (
  <ThemeProvider>
    <ProgressProvider>
      <StudioContent />
    </ProgressProvider>
  </ThemeProvider>
);

export default StudioApp;
