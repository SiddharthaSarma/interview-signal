export type Category = 'Basics' | 'DSA' | 'LLD' | 'Frontend' | 'HLD';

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
  path: string;
  badge?: string;
  description?: string;
  section?: string;
}

export interface NavGroup {
  name: Category;
  topics: Topic[];
}

export interface TOCHeading {
  id: string;
  text: string;
  level: number;
}
