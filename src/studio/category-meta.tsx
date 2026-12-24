import React from 'react';
import {
  Blocks,
  BookOpen,
  Code2,
  LayoutGrid,
  Network,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import type { Category } from '../types';
import type { Tone } from './types';

/**
 * Shared discipline metadata for the reference shelf and the learning map:
 * icon, jewel tone and the one-line blurb used in group headings.
 */
export const CATEGORY_META: Record<Category, { icon: React.ReactNode; tone: Tone; blurb: string }> = {
  Basics: { icon: <BookOpen size={17} aria-hidden="true" />, tone: 'gold', blurb: 'Languages and notation' },
  DSA: { icon: <Code2 size={17} aria-hidden="true" />, tone: 'orange', blurb: 'Patterns and problem solving' },
  LLD: { icon: <Blocks size={17} aria-hidden="true" />, tone: 'gold', blurb: 'OOP, principles and machine coding' },
  HLD: { icon: <Network size={17} aria-hidden="true" />, tone: 'blue', blurb: 'Distributed systems and architecture' },
  AI: { icon: <Sparkles size={17} aria-hidden="true" />, tone: 'violet', blurb: 'ML, LLM apps, agents and inference' },
  Frontend: { icon: <LayoutGrid size={17} aria-hidden="true" />, tone: 'rose', blurb: 'UI systems and product design' },
  Career: { icon: <TrendingUp size={17} aria-hidden="true" />, tone: 'gold', blurb: 'Growth and staff-level scope' },
};
