import React, { useState, useMemo } from 'react';
import { Topic, NavGroup } from '../types';
import { 
  ChevronDown, 
  ChevronRight, 
  Search, 
  ChevronsLeft, 
  ChevronsRight, 
  BookOpen, 
  Code2, 
  Layers, 
  Layout, 
  Server,
  X
} from 'lucide-react';

interface SidebarProps {
  navGroups: NavGroup[];
  currentTopic: Topic;
  onSelectTopic: (topic: Topic) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const CATEGORY_ICONS: Record<string, React.ReactNode> = {
  Basics: <BookOpen className="w-4 h-4" />,
  DSA: <Code2 className="w-4 h-4" />,
  LLD: <Layers className="w-4 h-4" />,
  Frontend: <Layout className="w-4 h-4" />,
  HLD: <Server className="w-4 h-4" />,
};

export const Sidebar: React.FC<SidebarProps> = ({
  navGroups,
  currentTopic,
  onSelectTopic,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [collapsedCategories, setCollapsedCategories] = useState<Record<string, boolean>>({});

  const toggleCategory = (category: string) => {
    setCollapsedCategories(prev => ({
      ...prev,
      [category]: !prev[category]
    }));
  };

  const totalTopics = useMemo(() => {
    return navGroups.reduce((acc, g) => acc + g.topics.length, 0);
  }, [navGroups]);

  const filteredGroups = useMemo(() => {
    if (!searchQuery.trim()) return navGroups;
    const q = searchQuery.toLowerCase();
    return navGroups
      .map(group => ({
        ...group,
        topics: group.topics.filter(
          t => t.title.toLowerCase().includes(q) || t.id.toLowerCase().includes(q)
        )
      }))
      .filter(group => group.topics.length > 0);
  }, [navGroups, searchQuery]);

  return (
    <>
      {/* Mobile Backdrop */}
      {mobileOpen && (
        <div
          className="fixed inset-0 bg-black/60 backdrop-blur-xs z-40 lg:hidden"
          onClick={onCloseMobile}
        />
      )}

      {/* Main Sidebar */}
      <aside
        className={`fixed top-0 left-0 bottom-0 z-50 flex flex-col bg-[var(--bg-secondary)] border-r border-[var(--border)] transition-all duration-200 ease-in-out
          ${collapsed ? 'w-16' : 'w-72'}
          ${mobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}
        `}
      >
        {/* Header */}
        <div className="flex items-center justify-between h-14 px-3.5 border-b border-[var(--border)] shrink-0">
          {!collapsed && (
            <div className="flex items-center gap-2.5 overflow-hidden">
              <span className="p-1.5 bg-[var(--bg-tertiary)] rounded-lg text-[var(--accent)] border border-[var(--border)]">
                <Code2 className="w-4.5 h-4.5" />
              </span>
              <span className="font-bold text-sm text-[var(--text-primary)] truncate tracking-tight">
                Interview Prep
              </span>
            </div>
          )}

          <div className="flex items-center gap-1 ml-auto">
            {/* Mobile close button */}
            <button
              onClick={onCloseMobile}
              className="lg:hidden p-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)] rounded-md transition-colors"
              title="Close menu"
            >
              <X className="w-4 h-4" />
            </button>

            {/* Desktop collapse toggle */}
            <button
              onClick={onToggleCollapse}
              className="hidden lg:flex items-center justify-center p-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)] rounded-md transition-colors"
              title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            >
              {collapsed ? <ChevronsRight className="w-4 h-4" /> : <ChevronsLeft className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Search Bar */}
        {!collapsed && (
          <div className="p-3 border-b border-[var(--border)] shrink-0">
            <div className="relative">
              <Search className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Search topics... (/)"
                className="w-full bg-[var(--bg-primary)] border border-[var(--border)] focus:border-[var(--accent)] focus:outline-none rounded-lg py-1.5 pl-8 pr-7 text-xs text-[var(--text-primary)] placeholder-[var(--text-muted)] transition-all"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        )}

        {/* Navigation List */}
        <div className="flex-1 overflow-y-auto py-3 px-2 space-y-4">
          {filteredGroups.map(group => {
            const isCatCollapsed = collapsedCategories[group.name] && !searchQuery;
            return (
              <div key={group.name} className="space-y-1">
                {/* Category Header */}
                {!collapsed ? (
                  <button
                    onClick={() => toggleCategory(group.name)}
                    className="w-full flex items-center justify-between px-2 py-1 text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] hover:text-[var(--text-secondary)] transition-colors"
                  >
                    <div className="flex items-center gap-1.5">
                      <span className="text-[var(--accent)]">{CATEGORY_ICONS[group.name]}</span>
                      <span>{group.name}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] bg-[var(--bg-tertiary)] text-[var(--text-muted)] px-1.5 py-0.5 rounded-full font-mono">
                        {group.topics.length}
                      </span>
                      {isCatCollapsed ? (
                        <ChevronRight className="w-3 h-3 text-[var(--text-muted)]" />
                      ) : (
                        <ChevronDown className="w-3 h-3 text-[var(--text-muted)]" />
                      )}
                    </div>
                  </button>
                ) : (
                  <div 
                    className="flex justify-center py-2 text-[var(--text-muted)] border-b border-[var(--border)]"
                    title={group.name}
                  >
                    {CATEGORY_ICONS[group.name]}
                  </div>
                )}

                {/* Topics in category */}
                {(!isCatCollapsed || collapsed) && (
                  <ul className="space-y-0.5">
                    {group.topics.map((topic, index) => {
                      const isActive = currentTopic.id === topic.id;
                      const prevTopic = index > 0 ? group.topics[index - 1] : null;
                      const showSectionHeader = !collapsed && topic.section && (!prevTopic || prevTopic.section !== topic.section);

                      return (
                        <React.Fragment key={topic.id}>
                          {showSectionHeader && (
                            <li className="pt-2.5 pb-1 px-2 flex items-center gap-2 select-none">
                              <span className="text-[10px] uppercase font-bold tracking-wider text-[var(--accent)] opacity-85">
                                {topic.section}
                              </span>
                              <div className="flex-1 h-px bg-[var(--border)] opacity-60" />
                            </li>
                          )}
                          <li>
                            <button
                              onClick={() => {
                                onSelectTopic(topic);
                                if (window.innerWidth < 1024) onCloseMobile();
                              }}
                              title={collapsed ? topic.title : undefined}
                              className={`w-full text-left flex items-center gap-2 rounded-lg transition-all text-xs font-medium
                                ${collapsed 
                                  ? 'justify-center p-2.5' 
                                  : 'px-2.5 py-1.5'
                                }
                                ${isActive 
                                  ? 'bg-[var(--accent-subtle)] text-[var(--accent)] font-semibold shadow-xs border border-[var(--border-highlight)]' 
                                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)]/50 hover:text-[var(--text-primary)]'
                                }
                              `}
                            >
                              {collapsed ? (
                                <span
                                  className={`w-2 h-2 rounded-full shrink-0 ${
                                    isActive ? 'bg-[var(--accent)]' : 'bg-[var(--text-muted)]'
                                  }`}
                                />
                              ) : (
                                <>
                                  <span className="truncate flex-1">{topic.title}</span>
                                  {topic.badge && (
                                    <span className={`shrink-0 text-[9px] px-1.5 py-0.5 rounded font-mono uppercase tracking-wider ${
                                      topic.badge === 'new' 
                                        ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30' 
                                        : topic.badge === 'guide'
                                        ? 'bg-amber-500/15 text-amber-400 border border-amber-500/30'
                                        : 'bg-[var(--bg-tertiary)] text-[var(--text-muted)]'
                                    }`}>
                                      {topic.badge}
                                    </span>
                                  )}
                                </>
                              )}
                            </button>
                          </li>
                        </React.Fragment>
                      );
                    })}
                  </ul>
                )}
              </div>
            );
          })}

          {filteredGroups.length === 0 && !collapsed && (
            <div className="text-center py-8 px-4 text-[var(--text-muted)] text-xs">
              No topics matching &ldquo;{searchQuery}&rdquo;
            </div>
          )}
        </div>

        {/* Footer info */}
        {!collapsed && (
          <div className="p-3 border-t border-[var(--border)] bg-[var(--bg-secondary)] text-[11px] text-[var(--text-muted)] flex items-center justify-between shrink-0">
            <span className="font-mono">{totalTopics} Topics</span>
            <span className="bg-[var(--bg-tertiary)] text-[var(--text-secondary)] px-2 py-0.5 rounded text-[10px] font-mono">
              DSA &bull; LLD &bull; HLD
            </span>
          </div>
        )}
      </aside>
    </>
  );
};
