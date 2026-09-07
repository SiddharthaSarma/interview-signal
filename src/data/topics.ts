import { Category, NavGroup, Topic } from '../types';

export interface TopicMeta {
  id: string;
  title: string;
  category: Category;
  /** Path to the markdown source (relative to project root). */
  path: string;
  badge?: string;
}

const TOPIC_META: TopicMeta[] = [
  // Basics
  { id: 'python', title: 'Python Fundamentals', category: 'Basics', path: 'content/python-fundamentals.md' },
  { id: 'cpp', title: 'C++ Fundamentals', category: 'Basics', path: 'content/cpp-fundamentals.md' },
  { id: 'uml', title: 'UML Diagrams', category: 'Basics', path: 'content/uml-diagrams.md' },

  // DSA
  { id: 'graphs', title: 'Graphs', category: 'DSA', path: 'graphs/graph-notes.md' },
  { id: 'arrays', title: 'Arrays', category: 'DSA', path: 'content/arrays.md', badge: 'complete' },
  { id: 'linkedlists', title: 'Linked Lists', category: 'DSA', path: 'content/linked-lists.md' },
  { id: 'stacks-queues', title: 'Stacks & Queues', category: 'DSA', path: 'content/stacks-queues.md' },
  { id: 'heaps', title: 'Heaps', category: 'DSA', path: 'content/heaps.md' },
  { id: 'binary-search', title: 'Binary Search', category: 'DSA', path: 'content/binary-search.md' },
  { id: 'backtracking', title: 'Recursion & Backtracking', category: 'DSA', path: 'content/backtracking.md' },
  { id: 'trees', title: 'Trees', category: 'DSA', path: 'content/trees.md' },
  { id: 'tries', title: 'Tries', category: 'DSA', path: 'content/tries.md' },
  { id: 'dynamic-programming', title: 'Dynamic Programming', category: 'DSA', path: 'content/dynamic-programming.md' },

  // LLD
  { id: 'oop', title: 'OOP & Design Patterns', category: 'LLD', path: 'content/oop-design-patterns.md' },
  { id: 'solid-principles', title: 'SOLID Principles', category: 'LLD', path: 'content/solid-principles.md' },
  { id: 'lld-problems', title: 'LLD Machine Coding', category: 'LLD', path: 'content/lld-problems.md' },
  { id: 'lld-parking-lot', title: 'LLD: Parking Lot', category: 'LLD', path: 'content/lld-parking-lot.md' },
  { id: 'lld-rate-limiter', title: 'LLD: Rate Limiter', category: 'LLD', path: 'content/lld-rate-limiter.md' },
  { id: 'lld-splitwise', title: 'LLD: Splitwise', category: 'LLD', path: 'content/lld-splitwise.md' },
  { id: 'lld-elevator-system', title: 'LLD: Elevator System', category: 'LLD', path: 'content/lld-elevator-system.md' },

  // Frontend
  { id: 'design-system', title: 'Design System', category: 'Frontend', path: 'content/frontend-design-system.md' },
  { id: 'solid-vue3', title: 'SOLID in Vue 3', category: 'Frontend', path: 'content/solid-vue3.md' },
  { id: 'newsfeed', title: 'News Feed', category: 'Frontend', path: 'content/frontend-newsfeed.md' },
  { id: 'autocomplete', title: 'Autocomplete', category: 'Frontend', path: 'content/frontend-autocomplete.md' },
  { id: 'pinterest', title: 'Pinterest Grid', category: 'Frontend', path: 'content/frontend-pinterest.md' },
  { id: 'rich-text-editor', title: 'Rich Text Editor', category: 'Frontend', path: 'content/frontend-rich-text-editor.md' },
  { id: 'google-docs', title: 'Google Docs (Collab)', category: 'Frontend', path: 'content/frontend-google-docs.md' },
  { id: 'design-tool', title: 'Design Tool (Figma-style)', category: 'Frontend', path: 'content/frontend-design-tool.md' },
  { id: 'video-streaming', title: 'Video Streaming (Netflix-style)', category: 'Frontend', path: 'content/frontend-video-streaming.md' },
  { id: 'radio-framework', title: 'RADIO Framework (Frontend)', category: 'Frontend', path: 'content/frontend-radio-framework.md' },

  // HLD
  { id: 'hld-fundamentals', title: 'HLD Fundamentals', category: 'HLD', path: 'content/hld-fundamentals.md' },
  { id: 'hld-process', title: 'System Design Process', category: 'HLD', path: 'content/hld-system-design-process.md' },
  { id: 'hld-radio', title: 'RADIO Framework (HLD)', category: 'HLD', path: 'content/hld-radio-framework.md' },
  { id: 'hld-load-balancing', title: 'Load Balancing', category: 'HLD', path: 'content/hld-load-balancing.md' },
  { id: 'hld-caching', title: 'Caching', category: 'HLD', path: 'content/hld-caching.md' },
  { id: 'hld-databases', title: 'Databases & Storage', category: 'HLD', path: 'content/hld-databases.md' },
  { id: 'hld-messaging', title: 'Messaging & Async', category: 'HLD', path: 'content/hld-messaging.md' },
  { id: 'hld-cap', title: 'CAP & Consistency', category: 'HLD', path: 'content/hld-cap-consistency.md' },
  { id: 'hld-cdn', title: 'CDN & Media', category: 'HLD', path: 'content/hld-cdn-media.md' },
  { id: 'hld-microservices', title: 'Microservices', category: 'HLD', path: 'content/hld-microservices.md' },
  { id: 'hld-distributed', title: 'Distributed Systems', category: 'HLD', path: 'content/hld-distributed-systems.md' },
  { id: 'hld-design-problems', title: 'Design Case Studies', category: 'HLD', path: 'content/hld-design-problems.md' },
  { id: 'hld-security', title: 'Security', category: 'HLD', path: 'content/hld-security.md' },
];

const CATEGORY_ORDER: Category[] = ['Basics', 'DSA', 'LLD', 'Frontend', 'HLD'];

export const TOPICS: Topic[] = TOPIC_META.map(({ id, title, category, path, badge }) => ({
  id,
  title,
  category,
  path,
  badge,
}));

export const NAV_GROUPS: NavGroup[] = CATEGORY_ORDER.map(name => ({
  name,
  topics: TOPICS.filter(t => t.category === name),
}));

/**
 * Load the markdown source for a topic.
 *
 * In the Vite build the `.md` files are bundled as raw string imports
 * (`assetsInclude: ['**\/*.md']`), so content is available offline and at
 * the initial page load. If a source file is not part of the bundle it is
 * fetched from the same origin — this keeps the deployed app working even
 * when a markdown file was added to the repo after the last deploy.
 */
export const fetchTopicContent = async (topic: Topic): Promise<string> => {
  const rawModules = import.meta.glob('../../**/*.md', { query: '?raw', import: 'default', eager: false });

  const moduleKeys = Object.keys(rawModules);
  const exactKey = moduleKeys.find(key => key.endsWith(`/${topic.path}`));
  const resolver = exactKey ? rawModules[exactKey] : null;

  if (resolver) {
    return (await resolver()) as string;
  }

  const response = await fetch(topic.path);
  if (!response.ok) {
    throw new Error(`Failed to load ${topic.path}`);
  }
  return response.text();
};
