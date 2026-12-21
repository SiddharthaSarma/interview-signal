import { Blocks, Code2, LayoutGrid, Network, Sparkles, type LucideIcon } from 'lucide-react';

const ICONS: Record<string, LucideIcon> = {
  code: Code2,
  blocks: Blocks,
  network: Network,
  spark: Sparkles,
  layout: LayoutGrid,
};

export function trackIcon(name: string): LucideIcon {
  return ICONS[name] ?? Sparkles;
}
