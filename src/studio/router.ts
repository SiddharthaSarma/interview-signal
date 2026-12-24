import { useSyncExternalStore } from 'react';
import { CATEGORY_ORDER, TOPICS } from '../data/topics';
import type { Category } from '../types';

export type Route =
  | { page: 'today' }
  | { page: 'learn' }
  | { page: 'track'; trackId: string }
  | { page: 'lesson'; lessonId: string }
  | { page: 'practice' }
  | { page: 'recall'; trackId?: string }
  | { page: 'answer'; questionId?: string; trackId?: string }
  | { page: 'interview'; live: boolean }
  | { page: 'progress' }
  | { page: 'library' }
  | { page: 'map'; discipline?: Category }
  | { page: 'reference'; topicId: string }
  | { page: 'notes'; topicId: string };

const topicIds = new Set(TOPICS.map((topic) => topic.id));

export function parseHash(hash: string): Route {
  const raw = hash.replace(/^#/, '');
  if (!raw || raw === '/') return { page: 'today' };

  // Legacy topic hashes such as #arrays keep working for all 91 topics. They open
  // the canonical reference route: studio-backed topics render the structured
  // reference, archive-only topics render their original full notes (StudioApp).
  if (!raw.startsWith('/')) {
    if (topicIds.has(raw)) return { page: 'reference', topicId: raw };
    return { page: 'today' };
  }

  const [pathPart, queryPart = ''] = raw.split('?');
  const segments = pathPart.split('/').filter(Boolean).map((part) => {
    try {
      return decodeURIComponent(part);
    } catch {
      return part;
    }
  });
  const query = new URLSearchParams(queryPart);
  const [root, second, third] = segments;

  switch (root) {
    case 'today':
      return { page: 'today' };
    case 'learn':
      return second ? { page: 'track', trackId: second } : { page: 'learn' };
    case 'lesson':
      return second ? { page: 'lesson', lessonId: second } : { page: 'learn' };
    case 'practice': {
      if (second === 'recall') return { page: 'recall', trackId: third || query.get('track') || undefined };
      if (second === 'answer') return { page: 'answer', questionId: third || undefined, trackId: query.get('track') || undefined };
      return { page: 'practice' };
    }
    case 'interview':
      return { page: 'interview', live: second === 'session' };
    case 'progress':
      return { page: 'progress' };
    case 'library':
      return { page: 'library' };
    case 'map': {
      // `#/map` renders the whole curriculum map; `#/map?discipline=HLD`
      // opens it filtered to one discipline (used by track and path-strip links).
      const requested = query.get('discipline');
      const discipline =
        requested && (CATEGORY_ORDER as readonly string[]).includes(requested)
          ? (requested as Category)
          : undefined;
      return { page: 'map', discipline };
    }
    case 'reference':
      // Known ids open the reference reader; unknown ids still open it so the
      // page's not-found state renders instead of falling back to the library.
      return second ? { page: 'reference', topicId: second } : { page: 'library' };
    case 'notes':
      // Full notes work for every topic: studio-backed topics show the original
      // deep dive, and archive-only topics have no other view.
      return second ? { page: 'notes', topicId: second } : { page: 'library' };
    default:
      return { page: 'today' };
  }
}

function subscribe(callback: () => void) {
  window.addEventListener('hashchange', callback);
  window.addEventListener('popstate', callback);
  return () => {
    window.removeEventListener('hashchange', callback);
    window.removeEventListener('popstate', callback);
  };
}

function getSnapshot() {
  return window.location.hash;
}

function getServerSnapshot() {
  return '';
}

/** Observable hash-based route. */
export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  return parseHash(hash);
}

export function navigate(path: string): void {
  const next = path.startsWith('#') ? path : `#${path.startsWith('/') ? path : `/${path}`}`;
  if (window.location.hash === next) {
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    return;
  }
  window.location.hash = next;
}

export const paths = {
  today: '/today',
  learn: '/learn',
  track: (trackId: string) => `/learn/${trackId}`,
  lesson: (lessonId: string) => `/lesson/${lessonId}`,
  practice: '/practice',
  recall: (trackId?: string) => (trackId ? `/practice/recall/${trackId}` : '/practice/recall'),
  answer: (questionId?: string, trackId?: string) => {
    if (questionId) return `/practice/answer/${questionId}`;
    return trackId ? `/practice/answer?track=${encodeURIComponent(trackId)}` : '/practice/answer';
  },
  interview: '/interview',
  interviewSession: '/interview/session',
  progress: '/progress',
  library: '/library',
  map: (discipline?: Category) =>
    discipline ? `/map?discipline=${encodeURIComponent(discipline)}` : '/map',
  reference: (topicId: string) => `/reference/${topicId}`,
  notes: (topicId: string) => `/notes/${topicId}`,
};
