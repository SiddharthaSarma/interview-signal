import { Category, NavGroup, Topic } from '../types';

export interface TopicMeta {
  id: string;
  title: string;
  category: Category;
  /** Path to the markdown source (relative to project root). */
  path: string;
  badge?: string;
  section?: string;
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

  // HLD — Fundamentals & Core Components
  { id: 'hld-fundamentals', title: 'HLD Fundamentals', category: 'HLD', section: 'Fundamentals & Building Blocks', path: 'content/hld-fundamentals.md' },
  { id: 'hld-process', title: 'System Design Process', category: 'HLD', section: 'Fundamentals & Building Blocks', path: 'content/hld-system-design-process.md' },
  { id: 'hld-radio', title: 'RADIO Framework (HLD)', category: 'HLD', section: 'Fundamentals & Building Blocks', path: 'content/hld-radio-framework.md' },
  { id: 'hld-load-balancing', title: 'Load Balancing', category: 'HLD', section: 'Fundamentals & Building Blocks', path: 'content/hld-load-balancing.md' },
  { id: 'hld-api-gateway', title: 'API Gateway & Proxies', category: 'HLD', section: 'Fundamentals & Building Blocks', path: 'content/hld-api-gateway.md', badge: 'new' },
  { id: 'hld-caching', title: 'Caching', category: 'HLD', section: 'Fundamentals & Building Blocks', path: 'content/hld-caching.md' },
  { id: 'hld-databases', title: 'Databases & Storage', category: 'HLD', section: 'Fundamentals & Building Blocks', path: 'content/hld-databases.md' },
  { id: 'hld-messaging', title: 'Messaging & Async', category: 'HLD', section: 'Fundamentals & Building Blocks', path: 'content/hld-messaging.md' },
  { id: 'hld-cap', title: 'CAP & Consistency', category: 'HLD', section: 'Fundamentals & Building Blocks', path: 'content/hld-cap-consistency.md' },
  { id: 'hld-cdn', title: 'CDN & Media', category: 'HLD', section: 'Fundamentals & Building Blocks', path: 'content/hld-cdn-media.md' },
  { id: 'hld-microservices', title: 'Microservices', category: 'HLD', section: 'Fundamentals & Building Blocks', path: 'content/hld-microservices.md' },
  { id: 'hld-distributed', title: 'Distributed Systems', category: 'HLD', section: 'Fundamentals & Building Blocks', path: 'content/hld-distributed-systems.md' },
  { id: 'hld-security', title: 'Security', category: 'HLD', section: 'Fundamentals & Building Blocks', path: 'content/hld-security.md' },

  // HLD — Real-World Interview Questions
  { id: 'hld-interview-framework', title: 'Master Interview Approach', category: 'HLD', section: 'Real-World Interview Questions', path: 'content/hld-interview-framework.md', badge: 'guide' },
  { id: 'hld-design-url-shortener', title: 'Design: URL Shortener', category: 'HLD', section: 'Real-World Interview Questions', path: 'content/hld-design-url-shortener.md', badge: 'tinyurl' },
  { id: 'hld-design-news-feed', title: 'Design: News Feed (Twitter)', category: 'HLD', section: 'Real-World Interview Questions', path: 'content/hld-design-news-feed.md', badge: 'feed' },
  { id: 'hld-design-instagram', title: 'Design: Photo Feed & Media Upload (Instagram)', category: 'HLD', section: 'Real-World Interview Questions', path: 'content/hld-design-instagram.md', badge: 'photo' },
  { id: 'hld-design-chat-system', title: 'Design: Chat App (WhatsApp)', category: 'HLD', section: 'Real-World Interview Questions', path: 'content/hld-design-chat-system.md', badge: 'chat' },
  { id: 'hld-design-video-streaming', title: 'Design: Video Platform (YouTube)', category: 'HLD', section: 'Real-World Interview Questions', path: 'content/hld-design-video-streaming.md', badge: 'video' },
  { id: 'hld-design-ride-sharing', title: 'Design: Ride-Sharing (Uber)', category: 'HLD', section: 'Real-World Interview Questions', path: 'content/hld-design-ride-sharing.md', badge: 'geo' },
  { id: 'hld-design-rate-limiter', title: 'Design: Rate Limiter', category: 'HLD', section: 'Real-World Interview Questions', path: 'content/hld-design-rate-limiter.md', badge: 'system' },
  { id: 'hld-design-autocomplete', title: 'Design: Search Autocomplete', category: 'HLD', section: 'Real-World Interview Questions', path: 'content/hld-design-autocomplete.md', badge: 'search' },
  { id: 'hld-design-ecommerce', title: 'Design: Flash Sale / Tickets', category: 'HLD', section: 'Real-World Interview Questions', path: 'content/hld-design-ecommerce.md', badge: 'ecom' },
  { id: 'hld-design-web-crawler', title: 'Design: Web Crawler', category: 'HLD', section: 'Real-World Interview Questions', path: 'content/hld-design-web-crawler.md', badge: 'crawler' },
  { id: 'hld-design-problems', title: 'All Case Studies Overview', category: 'HLD', section: 'Real-World Interview Questions', path: 'content/hld-design-problems.md', badge: 'all' },
];

const CATEGORY_ORDER: Category[] = ['Basics', 'DSA', 'LLD', 'Frontend', 'HLD'];

export const TOPICS: Topic[] = TOPIC_META.map(({ id, title, category, path, badge, section }) => ({
  id,
  title,
  category,
  path,
  badge,
  section,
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
