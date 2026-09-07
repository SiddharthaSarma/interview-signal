import React, { useEffect, useState } from 'react';
import { TOCHeading } from '../types';
import { ChevronsRight, ChevronsLeft, List } from 'lucide-react';

interface TableOfContentsProps {
  headings: TOCHeading[];
  collapsed: boolean;
  onToggleCollapse: () => void;
  onSelectHeading: (id: string) => void;
}

export const TableOfContents: React.FC<TableOfContentsProps> = ({
  headings,
  collapsed,
  onToggleCollapse,
  onSelectHeading
}) => {
  const [activeId, setActiveId] = useState<string>('');

  useEffect(() => {
    if (headings.length === 0) return;

    const handleScroll = () => {
      const scrollPosition = window.scrollY + 120;
      let currentId = headings[0]?.id || '';

      for (const h of headings) {
        const el = document.getElementById(h.id);
        if (el && el.offsetTop <= scrollPosition) {
          currentId = h.id;
        }
      }

      setActiveId(currentId);
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    handleScroll();

    return () => window.removeEventListener('scroll', handleScroll);
  }, [headings]);

  if (headings.length === 0) {
    return null;
  }

  return (
    <aside
      className={`fixed top-14 right-0 bottom-0 z-20 hidden xl:flex flex-col bg-[var(--bg-secondary)] border-l border-[var(--border)] transition-all duration-200 ease-in-out
        ${collapsed ? 'w-12' : 'w-64'}
      `}
    >
      {/* Header */}
      <div className="flex items-center justify-between h-12 px-3.5 border-b border-[var(--border)] shrink-0">
        {!collapsed ? (
          <div className="flex items-center gap-2 text-[11px] font-bold text-[var(--text-secondary)] uppercase tracking-wider font-mono">
            <List className="w-3.5 h-3.5 text-[var(--accent)]" />
            <span>On This Page</span>
          </div>
        ) : (
          <span className="mx-auto text-[var(--text-muted)]">
            <List className="w-4 h-4" />
          </span>
        )}

        <button
          onClick={onToggleCollapse}
          className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)] rounded-md transition-colors"
          title={collapsed ? 'Expand Table of Contents' : 'Collapse Table of Contents'}
        >
          {collapsed ? <ChevronsLeft className="w-4 h-4" /> : <ChevronsRight className="w-4 h-4" />}
        </button>
      </div>

      {/* Headings list */}
      {!collapsed && (
        <nav className="flex-1 overflow-y-auto py-3 px-3 space-y-0.5 text-xs">
          {headings.map((h, idx) => {
            const isActive = activeId === h.id;
            const indentClass =
              h.level === 1 ? 'pl-2.5' : h.level === 2 ? 'pl-4' : 'pl-6';

            return (
              <button
                key={`${h.id}-${idx}`}
                onClick={() => onSelectHeading(h.id)}
                className={`w-full text-left py-1.5 pr-2 rounded-md transition-all truncate block ${indentClass}
                  ${isActive 
                    ? 'text-[var(--accent)] font-semibold bg-[var(--accent-subtle)] border-l-2 border-[var(--accent)]' 
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)]/50'
                  }
                `}
                title={h.text}
              >
                {h.text}
              </button>
            );
          })}
        </nav>
      )}
    </aside>
  );
};
