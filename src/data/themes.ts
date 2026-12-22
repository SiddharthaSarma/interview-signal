import { AppTheme, ThemeConfig } from '../types';
import type { StudioTheme } from '../studio/types';

export type MermaidTheme = AppTheme | StudioTheme;

export const THEMES: ThemeConfig[] = [
  {
    id: 'midnight',
    name: 'Signal Pine',
    description: 'Deep pine and cream with signal-orange accents',
    accentColor: '#ff9b75',
    bgPreview: '#0e2a21',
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

export const THEME_MERMAID_CONFIG: Record<MermaidTheme, {
  primaryColor: string;
  primaryBorderColor: string;
  lineColor: string;
  clusterBorder: string;
  titleColor: string;
  nodeText: string;
}> = {
  midnight: {
    primaryColor: '#1c2a24',
    primaryBorderColor: '#ff7d52',
    lineColor: '#ff7d52',
    clusterBorder: '#2d3c34',
    titleColor: '#c3cdc6',
    nodeText: '#f1ebdd',
  },
  day: {
    primaryColor: '#143a2e',
    primaryBorderColor: '#ff9b75',
    lineColor: '#ff9b75',
    clusterBorder: '#2b4f43',
    titleColor: '#d3cabb',
    nodeText: '#faf4e5',
  },
  night: {
    primaryColor: '#1c2a24',
    primaryBorderColor: '#ff7d52',
    lineColor: '#ff7d52',
    clusterBorder: '#2d3c34',
    titleColor: '#c3cdc6',
    nodeText: '#f1ebdd',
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

/**
 * Extended palette for the non-flowchart Mermaid families used in the full
 * notes (sequence, class, gantt, xy chart). The base config above drives
 * flowcharts/state nodes; these values keep the remaining diagram types on the
 * studio palette in each reading-slab mode.
 */
export interface MermaidDiagramPalette {
  actorBkg: string;
  actorBorder: string;
  actorText: string;
  actorLine: string;
  signal: string;
  labelBoxBkg: string;
  loopText: string;
  noteBkg: string;
  noteBorder: string;
  activationBkg: string;
  activationBorder: string;
  sequenceNumber: string;
  sectionBkg: string;
  altSectionBkg: string;
  sectionBkg2: string;
  taskBkg: string;
  taskBorder: string;
  taskText: string;
  taskTextDark: string;
  taskTextOutside: string;
  activeTaskBkg: string;
  activeTaskBorder: string;
  doneTaskBkg: string;
  doneTaskBorder: string;
  grid: string;
  todayLine: string;
  critBkg: string;
  critBorder: string;
  plotColors: string;
}

const DAY_DIAGRAM_PALETTE: MermaidDiagramPalette = {
  actorBkg: '#143a2e', // rail
  actorBorder: '#a8bfb4', // rail-muted
  actorText: '#faf4e5', // cream
  actorLine: '#a8bfb4',
  signal: '#ff9b75', // lightened signal orange
  labelBoxBkg: '#1d4b3e', // pine-mid
  loopText: '#faf4e5',
  noteBkg: '#1d4b3e',
  noteBorder: '#ff9b75',
  activationBkg: '#1d4b3e',
  activationBorder: '#a8bfb4',
  sequenceNumber: '#faf4e5',
  sectionBkg: '#143a2e',
  altSectionBkg: '#0e2a21',
  sectionBkg2: '#1d4b3e',
  taskBkg: '#1d4b3e',
  taskBorder: '#ff9b75',
  taskText: '#faf4e5',
  taskTextDark: '#0e2a21', // pine-deep on orange/cream bars
  taskTextOutside: '#faf4e5',
  activeTaskBkg: '#ff9b75',
  activeTaskBorder: '#ff9b75',
  doneTaskBkg: '#faf4e5',
  doneTaskBorder: '#a8bfb4',
  grid: '#3b5a4e',
  todayLine: '#ff9b75',
  critBkg: '#ff9388',
  critBorder: '#ff9388',
  plotColors: '#ff9b75,#8bd3a8,#d3cabb,#b8a1ff,#9db9ff,#e6bd78,#ff9388,#9fd7b8,#c5b2ff,#f2d391',
};

const NIGHT_DIAGRAM_PALETTE: MermaidDiagramPalette = {
  actorBkg: '#1c2a24', // studio surface-raised
  actorBorder: '#8e9d94', // studio muted
  actorText: '#f1ebdd', // studio ink
  actorLine: '#8e9d94',
  signal: '#ff7d52', // studio signal
  labelBoxBkg: '#1c2a24',
  loopText: '#f1ebdd',
  noteBkg: '#1c2a24',
  noteBorder: '#ff7d52',
  activationBkg: '#1c2a24',
  activationBorder: '#8e9d94',
  sequenceNumber: '#f1ebdd',
  sectionBkg: '#17221d', // studio surface
  altSectionBkg: '#101814', // studio paper
  sectionBkg2: '#1c2a24',
  taskBkg: '#1c2a24',
  taskBorder: '#ff7d52',
  taskText: '#f1ebdd',
  taskTextDark: '#17221d', // studio surface on orange/cream bars
  taskTextOutside: '#f1ebdd',
  activeTaskBkg: '#ff7d52',
  activeTaskBorder: '#ff7d52',
  doneTaskBkg: '#f1ebdd',
  doneTaskBorder: '#8e9d94',
  grid: '#3b5a4e',
  todayLine: '#ff7d52',
  critBkg: '#ff9388',
  critBorder: '#ff9388',
  plotColors: '#ff7d52,#8bd3a8,#c3cdc6,#b8a1ff,#9db9ff,#e6bd78,#ff9388,#9fd7b8,#c5b2ff,#f2d391',
};

export const MERMAID_DIAGRAM_CONFIG: Record<'day' | 'night', MermaidDiagramPalette> = {
  day: DAY_DIAGRAM_PALETTE,
  night: NIGHT_DIAGRAM_PALETTE,
};
