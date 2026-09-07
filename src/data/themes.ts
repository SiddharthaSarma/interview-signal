import { AppTheme, ThemeConfig } from '../types';

export const THEMES: ThemeConfig[] = [
  {
    id: 'midnight',
    name: 'Midnight Slate',
    description: 'Deep obsidian with electric cyan accents',
    accentColor: '#38bdf8',
    bgPreview: '#0b0f17',
  },
  {
    id: 'linear',
    name: 'Linear Violet',
    description: 'Cosmic indigo with radiant lavender accents',
    accentColor: '#818cf8',
    bgPreview: '#090912',
  },
  {
    id: 'emerald',
    name: 'Cyber Mint',
    description: 'High-contrast obsidian with mint emerald accents',
    accentColor: '#10b981',
    bgPreview: '#060d09',
  },
  {
    id: 'amber',
    name: 'Warm Espresso',
    description: 'Rich dark espresso with warm amber gold',
    accentColor: '#f59e0b',
    bgPreview: '#0e0b08',
  },
  {
    id: 'nord',
    name: 'Nordic Frost',
    description: 'Polar dark twilight with arctic teal accents',
    accentColor: '#2dd4bf',
    bgPreview: '#0b1116',
  },
];

export const THEME_MERMAID_CONFIG: Record<AppTheme, {
  primaryColor: string;
  primaryBorderColor: string;
  lineColor: string;
  clusterBorder: string;
  titleColor: string;
  nodeText: string;
}> = {
  midnight: {
    primaryColor: '#111827',
    primaryBorderColor: '#38bdf8',
    lineColor: '#38bdf8',
    clusterBorder: '#1e293b',
    titleColor: '#94a3b8',
    nodeText: '#f1f5f9',
  },
  linear: {
    primaryColor: '#131122',
    primaryBorderColor: '#818cf8',
    lineColor: '#818cf8',
    clusterBorder: '#272343',
    titleColor: '#a5b4fc',
    nodeText: '#f8fafc',
  },
  emerald: {
    primaryColor: '#0c1612',
    primaryBorderColor: '#10b981',
    lineColor: '#10b981',
    clusterBorder: '#162e24',
    titleColor: '#6ee7b7',
    nodeText: '#f0fdf4',
  },
  amber: {
    primaryColor: '#19130d',
    primaryBorderColor: '#f59e0b',
    lineColor: '#f59e0b',
    clusterBorder: '#2f2317',
    titleColor: '#fcd34d',
    nodeText: '#fef3c7',
  },
  nord: {
    primaryColor: '#0f171e',
    primaryBorderColor: '#2dd4bf',
    lineColor: '#2dd4bf',
    clusterBorder: '#172733',
    titleColor: '#5eead4',
    nodeText: '#f0fdfa',
  },
};
