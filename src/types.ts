export type Category = 'Basics' | 'DSA' | 'LLD' | 'Frontend' | 'HLD' | 'AI' | 'Career';

export type AppTheme = 'midnight' | 'linear' | 'emerald' | 'amber' | 'nord';

export interface ThemeConfig {
  id: AppTheme;
  name: string;
  description: string;
  accentColor: string;
  bgPreview: string;
}

export interface Topic {
  id: string;
  title: string;
  category: Category;
  /** Optional display title of the topic's subsection within its category. */
  section?: string;
  path: string;
  badge?: string;
  description?: string;
}

export interface NavSection {
  id: string;
  title: string;
  topics: Topic[];
}

export type NavGroup =
  | { name: Category; topics: Topic[]; sections?: never }
  | { name: Category; sections: NavSection[]; topics?: never };

export interface TOCHeading {
  id: string;
  text: string;
  level: number;
}
