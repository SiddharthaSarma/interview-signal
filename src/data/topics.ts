import type { Category, NavGroup, NavSection, Topic } from '../types';

export interface TopicMeta {
  id: string;
  title: string;
  category: Category;
  /** Optional subsection within the category; used for HLD and AI learning paths. */
  section?: string;
  /** Path to the markdown source (relative to project root). */
  path: string;
  badge?: string;
  description?: string;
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
  { id: 'hld-design-notification', title: 'Design: Notification System', category: 'HLD', section: 'Real-World Interview Questions', path: 'content/hld-design-notification.md', badge: 'notify' },
  { id: 'hld-design-payment-ledger', title: 'Design: Payment & Ledger', category: 'HLD', section: 'Real-World Interview Questions', path: 'content/hld-design-payment-ledger.md', badge: 'pay' },
  { id: 'hld-design-search-engine', title: 'Design: Search Engine', category: 'HLD', section: 'Real-World Interview Questions', path: 'content/hld-design-search-engine.md', badge: 'websearch' },
  { id: 'hld-design-cloud-storage', title: 'Design: Cloud Storage & Sync', category: 'HLD', section: 'Real-World Interview Questions', path: 'content/hld-design-cloud-storage.md', badge: 'storage' },
  { id: 'hld-design-job-scheduler', title: 'Design: Job Scheduler & Workflows', category: 'HLD', section: 'Real-World Interview Questions', path: 'content/hld-design-job-scheduler.md', badge: 'scheduler' },
  { id: 'hld-design-observability', title: 'Design: Observability Platform', category: 'HLD', section: 'Real-World Interview Questions', path: 'content/hld-design-observability.md', badge: 'observe' },
  { id: 'hld-design-distributed-cache', title: 'Design: Distributed Cache', category: 'HLD', section: 'Real-World Interview Questions', path: 'content/hld-design-distributed-cache.md', badge: 'cache' },
  { id: 'hld-design-ad-click-aggregation', title: 'Design: Ad Click Aggregation', category: 'HLD', section: 'Real-World Interview Questions', path: 'content/hld-design-ad-click-aggregation.md', badge: 'analytics' },
  { id: 'hld-design-ticket-booking', title: 'Design: Ticket Booking', category: 'HLD', section: 'Real-World Interview Questions', path: 'content/hld-design-ticket-booking.md', badge: 'tickets' },
  { id: 'hld-design-proximity-search', title: 'Design: Proximity Search', category: 'HLD', section: 'Real-World Interview Questions', path: 'content/hld-design-proximity-search.md', badge: 'local' },
  { id: 'hld-design-kv-store', title: 'Design: Key-Value Store', category: 'HLD', section: 'Real-World Interview Questions', path: 'content/hld-design-kv-store.md', badge: 'kv' },
  { id: 'hld-design-leaderboard', title: 'Design: Leaderboard Backend', category: 'HLD', section: 'Real-World Interview Questions', path: 'content/hld-design-leaderboard.md', badge: 'game' },
  { id: 'hld-design-live-streaming', title: 'Design: Live Streaming & Chat', category: 'HLD', section: 'Real-World Interview Questions', path: 'content/hld-design-live-streaming.md', badge: 'live' },
  { id: 'hld-design-collaborative-editing', title: 'Design: Collaborative Editing', category: 'HLD', section: 'Real-World Interview Questions', path: 'content/hld-design-collaborative-editing.md', badge: 'collab' },
  { id: 'hld-design-recommendation', title: 'Design: Recommendation System', category: 'HLD', section: 'Real-World Interview Questions', path: 'content/hld-design-recommendation.md', badge: 'rank' },
  { id: 'hld-design-identity-auth', title: 'Design: Identity & SSO', category: 'HLD', section: 'Real-World Interview Questions', path: 'content/hld-design-identity-auth.md', badge: 'auth' },
  { id: 'hld-design-multi-region-dr', title: 'Design: Multi-Region & DR', category: 'HLD', section: 'Real-World Interview Questions', path: 'content/hld-design-multi-region-dr.md', badge: 'dr' },
  { id: 'hld-design-problems', title: 'All Case Studies Overview', category: 'HLD', section: 'Real-World Interview Questions', path: 'content/hld-design-problems.md', badge: 'all' },

  // AI — grouped into subsections following the learning path.
  // Start Here
  { id: 'ai-interview-prep', title: 'AI Interview Prep (Roadmap)', category: 'AI', section: 'Start Here', path: 'content/ai-interview-prep.md' },
  { id: 'ai-study-plan', title: 'Study Plan & Projects', category: 'AI', section: 'Start Here', path: 'content/ai-study-plan.md' },

  // Foundations: Math, Data & Classical ML
  { id: 'ai-math-foundations', title: 'Mathematics, Probability & Statistics for ML', category: 'AI', section: 'Foundations: Math, Data & Classical ML', path: 'content/ai-math-foundations.md' },
  { id: 'ai-experimentation-causal-inference', title: 'Experimentation & Causal Inference', category: 'AI', section: 'Foundations: Math, Data & Classical ML', path: 'content/ai-experimentation-causal-inference.md' },
  { id: 'ai-data-centric', title: 'Data-Centric AI: Labels, Feedback & Synthetic Data', category: 'AI', section: 'Foundations: Math, Data & Classical ML', path: 'content/ai-data-centric.md' },
  { id: 'ai-ml-system-design', title: 'Applied ML System Design', category: 'AI', section: 'Foundations: Math, Data & Classical ML', path: 'content/ai-ml-system-design.md' },

  // Model Foundations
  { id: 'ai-ml-fundamentals', title: 'ML Fundamentals', category: 'AI', section: 'Model Foundations', path: 'content/ai-ml-fundamentals.md' },
  { id: 'ai-deep-learning', title: 'Deep Learning', category: 'AI', section: 'Model Foundations', path: 'content/ai-deep-learning.md' },
  { id: 'ai-llm-fundamentals', title: 'LLM Fundamentals', category: 'AI', section: 'Model Foundations', path: 'content/ai-llm-fundamentals.md' },
  { id: 'ai-fine-tuning', title: 'Fine-Tuning & Model Adaptation', category: 'AI', section: 'Model Foundations', path: 'content/ai-fine-tuning.md' },

  // LLM Apps & Agents
  { id: 'ai-prompting-tools', title: 'Prompting & Tool Use', category: 'AI', section: 'LLM Apps & Agents', path: 'content/ai-prompting-tools.md' },
  { id: 'ai-rag', title: 'RAG Deep Dive', category: 'AI', section: 'LLM Apps & Agents', path: 'content/ai-rag.md' },
  { id: 'ai-agents-workflows', title: 'Agents & Workflows', category: 'AI', section: 'LLM Apps & Agents', path: 'content/ai-agents-workflows.md' },
  { id: 'ai-agent-harness', title: 'Agent Harness', category: 'AI', section: 'LLM Apps & Agents', path: 'content/ai-agent-harness.md' },
  { id: 'ai-mcp', title: 'Model Context Protocol (MCP)', category: 'AI', section: 'LLM Apps & Agents', path: 'content/ai-mcp.md' },
  { id: 'ai-langchain', title: 'LangChain & LangGraph', category: 'AI', section: 'LLM Apps & Agents', path: 'content/ai-langchain.md' },

  // Quality & Production
  { id: 'ai-evaluation', title: 'Evaluation & Metrics', category: 'AI', section: 'Quality & Production', path: 'content/ai-evaluation.md' },
  { id: 'ai-safety', title: 'Safety, Privacy & Reliability', category: 'AI', section: 'Quality & Production', path: 'content/ai-safety.md' },
  { id: 'ai-responsible-ai', title: 'Responsible AI: Fairness, Human Factors & Governance', category: 'AI', section: 'Quality & Production', path: 'content/ai-responsible-ai.md' },
  { id: 'ai-mlops', title: 'MLOps & Production', category: 'AI', section: 'Quality & Production', path: 'content/ai-mlops.md' },
  { id: 'ai-staff-llm-inference', title: 'Staff LLM Inference & Architecture', category: 'AI', section: 'Quality & Production', path: 'content/ai-staff-llm-inference.md' },

  // Learning: AI Inference Infra — an original, textbook-style guide to serving
  // large language models, from a single request through to multi-node fleets.
  // Ordered as the reading path in the textbook overview.
  { id: 'ai-inference-overview', title: 'AI Inference Infra — Overview', category: 'AI', section: 'Learning: AI Inference Infra', path: 'content/ai-inference-overview.md' },
  { id: 'ai-inference-life-of-a-call', title: 'Life of an LLM Call', category: 'AI', section: 'Learning: AI Inference Infra', path: 'content/ai-inference-life-of-a-call.md' },
  { id: 'ai-inference-napkin-math', title: 'Napkin Math: Tokens, VRAM & Cost', category: 'AI', section: 'Learning: AI Inference Infra', path: 'content/ai-inference-napkin-math.md' },
  { id: 'ai-inference-gateway-serving', title: 'Inference Gateways & Streaming', category: 'AI', section: 'Learning: AI Inference Infra', path: 'content/ai-inference-gateway-serving.md' },
  { id: 'ai-inference-engine-surgery', title: 'Inference Engine Surgery', category: 'AI', section: 'Learning: AI Inference Infra', path: 'content/ai-inference-engine-surgery.md' },
  { id: 'ai-inference-observability-profiling', title: 'Observability & Profiling', category: 'AI', section: 'Learning: AI Inference Infra', path: 'content/ai-inference-observability-profiling.md' },
  { id: 'ai-inference-kernels-quantization', title: 'Kernel Engineering & Quantization', category: 'AI', section: 'Learning: AI Inference Infra', path: 'content/ai-inference-kernels-quantization.md' },
  { id: 'ai-inference-kv-cache', title: 'KV Cache Management', category: 'AI', section: 'Learning: AI Inference Infra', path: 'content/ai-inference-kv-cache.md' },
  { id: 'ai-inference-scheduling-concurrency', title: 'Scheduling, Batching & Concurrency', category: 'AI', section: 'Learning: AI Inference Infra', path: 'content/ai-inference-scheduling-concurrency.md' },
  { id: 'ai-inference-dense-sparse-moe', title: 'Dense, Sparse & MoE Serving', category: 'AI', section: 'Learning: AI Inference Infra', path: 'content/ai-inference-dense-sparse-moe.md' },
  { id: 'ai-inference-cluster-fleet', title: 'Cluster & Fleet Engineering', category: 'AI', section: 'Learning: AI Inference Infra', path: 'content/ai-inference-cluster-fleet.md' },
  { id: 'ai-inference-distributed', title: 'Distributed Inference & Parallelism', category: 'AI', section: 'Learning: AI Inference Infra', path: 'content/ai-inference-distributed.md' },
  { id: 'ai-inference-optimization', title: 'Optimization Playbook', category: 'AI', section: 'Learning: AI Inference Infra', path: 'content/ai-inference-optimization.md' },
  { id: 'ai-inference-system-design', title: 'Production System Design & Incidents', category: 'AI', section: 'Learning: AI Inference Infra', path: 'content/ai-inference-system-design.md' },
  { id: 'ai-inference-practice-interviews', title: 'Practice & Interview Readiness', category: 'AI', section: 'Learning: AI Inference Infra', path: 'content/ai-inference-practice-interviews.md' },

  // Interview Practice
  { id: 'ai-system-design', title: 'AI System Design', category: 'AI', section: 'Interview Practice', path: 'content/ai-system-design.md' },
  { id: 'ai-coding-interviews', title: 'Coding & Practical Rounds', category: 'AI', section: 'Interview Practice', path: 'content/ai-coding-interviews.md' },
  { id: 'ai-interview-questions', title: 'Interview Question Bank', category: 'AI', section: 'Interview Practice', path: 'scripts/sources/ai-interview-questions.md' },
  { id: 'ai-production-questions', title: 'Production AI Interview Questions', category: 'AI', section: 'Interview Practice', path: 'scripts/sources/ai-production-interview-questions.md' },

  // Specialist Tracks
  { id: 'ai-ranking-recommenders', title: 'Ranking & Recommender Systems', category: 'AI', section: 'Specialist Tracks', path: 'content/ai-ranking-recommenders.md' },
  { id: 'ai-multimodal-document-voice', title: 'Multimodal, Document & Voice AI', category: 'AI', section: 'Specialist Tracks', path: 'content/ai-multimodal-document-voice.md' },
  { id: 'ai-reasoning-post-training', title: 'Reasoning, Verifiers & Modern Post-Training', category: 'AI', section: 'Specialist Tracks', path: 'content/ai-reasoning-post-training.md' },
  { id: 'ai-pretraining-distributed-training', title: 'Pretraining, Scaling & Distributed Training', category: 'AI', section: 'Specialist Tracks', path: 'content/ai-pretraining-distributed-training.md' },
  { id: 'ai-product-human-oversight', title: 'AI Product & Human Oversight Design', category: 'AI', section: 'Specialist Tracks', path: 'content/ai-product-human-oversight.md' },
  { id: 'ai-ssm-hybrid-architectures', title: 'SSM & Hybrid Model Architectures', category: 'AI', section: 'Specialist Tracks', path: 'content/ai-ssm-hybrid-architectures.md' },
  { id: 'ai-multimodal-realtime-serving', title: 'Multimodal & Realtime Serving', category: 'AI', section: 'Specialist Tracks', path: 'content/ai-multimodal-realtime-serving.md' },
  { id: 'ai-constrained-structured-decoding', title: 'Constrained & Structured Decoding', category: 'AI', section: 'Specialist Tracks', path: 'content/ai-constrained-structured-decoding.md' },
  { id: 'ai-multi-lora-serving', title: 'Multi-LoRA & Adaptive Model Serving', category: 'AI', section: 'Specialist Tracks', path: 'content/ai-multi-lora-serving.md' },
  { id: 'ai-sla-error-budgets', title: 'SLA, Error Budgets & Overload Economics', category: 'AI', section: 'Specialist Tracks', path: 'content/ai-sla-error-budgets.md' },
  { id: 'ai-unknown-output-scheduling', title: 'Unknown-Output & Fan-Out Scheduling', category: 'AI', section: 'Specialist Tracks', path: 'content/ai-unknown-output-scheduling.md' },
  { id: 'ai-quality-cascades', title: 'Quality-Aware Cascades & Benchmark Uncertainty', category: 'AI', section: 'Specialist Tracks', path: 'content/ai-quality-cascades.md' },

  // Career
  { id: 'principal-fullstack', title: 'Principal Engineer (Full-Stack)', category: 'Career', path: 'content/principal-fullstack.md' },
];

/** Display order of the reference shelf — the seven disciplines, in track order. */
export const CATEGORY_ORDER: Category[] = ['Basics', 'DSA', 'LLD', 'Frontend', 'HLD', 'AI', 'Career'];

export const CATEGORY_SECTION_ORDER: Partial<Record<Category, readonly string[]>> = {
  HLD: ['Fundamentals & Building Blocks', 'Real-World Interview Questions'],
  AI: [
    'Start Here',
    'Foundations: Math, Data & Classical ML',
    'Model Foundations',
    'LLM Apps & Agents',
    'Quality & Production',
    'Learning: AI Inference Infra',
    'Interview Practice',
    'Specialist Tracks',
  ],
};

const toSectionId = (title: string) =>
  title
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/**
 * The exported shelf is the exact validated TOPIC_META array — no trimming,
 * filtering or slicing. `scripts/validate-content.mjs` pins this parity and
 * rejects post-declaration mutation.
 */
export const TOPICS: Topic[] = TOPIC_META;

export const NAV_GROUPS: NavGroup[] = CATEGORY_ORDER.map(name => {
  const topics = TOPICS.filter(t => t.category === name);
  const sectionOrder = CATEGORY_SECTION_ORDER[name];
  if (!sectionOrder) {
    return { name, topics };
  }

  const sections: NavSection[] = sectionOrder
    .map(title => ({
      id: toSectionId(title),
      title,
      topics: topics.filter(t => t.section === title),
    }))
    .filter(section => section.topics.length > 0);

  const assignedCount = sections.reduce((count, section) => count + section.topics.length, 0);
  if (assignedCount !== topics.length) {
    throw new Error(`Every ${name} topic must belong to a configured subsection.`);
  }

  return { name, sections };
});

/**
 * Load the original full-notes markdown source for a topic.
 *
 * The archive is scoped to the three note roots that back the shelf:
 * `content/**\/*.md` (122 original notes), `graphs/**\/*.md` (graph notes) and
 * `scripts/sources/*.md` (the two AI bank source notes). In the Vite build these
 * are bundled as lazy raw-string chunks (`assetsInclude: ['**\/*.md']`). If a
 * note is not part of the bundle (e.g. added after the last deploy), it is
 * fetched from the same origin.
 */
export const fetchTopicContent = async (topic: Topic): Promise<string> => {
  const rawModules = import.meta.glob(
    ['../../content/**/*.md', '../../graphs/**/*.md', '../../scripts/sources/*.md'],
    { query: '?raw', import: 'default', eager: false }
  );

  const moduleKeys = Object.keys(rawModules);
  const exactKey = moduleKeys.find((key) => key.endsWith(`/${topic.path}`));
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
