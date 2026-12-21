import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  TrendingUp,
  BrainCircuit,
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
  AI: <BrainCircuit className="w-4 h-4" />,
  Career: <TrendingUp className="w-4 h-4" />,
};

const normalizeSearchText = (value: string) =>
  value
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const sectionKey = (category: string, sectionId: string) => `${category}:${sectionId}`;

const getGroupTopics = (group: NavGroup): Topic[] =>
  group.sections ? group.sections.flatMap(section => section.topics) : group.topics;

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
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    navGroups.forEach(group => {
      if (!group.sections) return;
      group.sections.forEach((section, index) => {
        const isActive = currentTopic.category === group.name && currentTopic.section === section.title;
        // Keep the active subsection visible; otherwise show the on-ramp first.
        initial[sectionKey(group.name, section.id)] =
          currentTopic.category === group.name ? !isActive : index !== 0;
      });
    });
    return initial;
  });
  const activeTopicRef = useRef<HTMLButtonElement>(null);

  const toggleCategory = (category: string) => {
    setCollapsedCategories(prev => ({
      ...prev,
      [category]: !prev[category]
    }));
  };

  const toggleSection = (category: string, sectionId: string) => {
    const key = sectionKey(category, sectionId);
    setCollapsedSections(prev => ({
      ...prev,
      [key]: !(prev[key] ?? false),
    }));
  };

  // Navigation (click, deep link, or markdown link) must reveal the active topic.
  useEffect(() => {
    setSearchQuery('');
    setCollapsedCategories(prev =>
      prev[currentTopic.category] ? { ...prev, [currentTopic.category]: false } : prev
    );

    const activeGroup = navGroups.find(group => group.name === currentTopic.category);
    const activeSection = activeGroup?.sections?.find(section => section.title === currentTopic.section);
    if (activeSection) {
      const key = sectionKey(currentTopic.category, activeSection.id);
      setCollapsedSections(prev => (prev[key] === false ? prev : { ...prev, [key]: false }));
    }
  }, [currentTopic.id, currentTopic.category, currentTopic.section, navGroups]);

  useEffect(() => {
    if (collapsed) return;
    if (!mobileOpen && window.innerWidth < 1024) return;
    activeTopicRef.current?.scrollIntoView({ block: 'nearest' });
  }, [currentTopic.id, collapsed, mobileOpen, searchQuery]);

  const normalizedQuery = normalizeSearchText(searchQuery);
  const isSearching = normalizedQuery.length > 0;

  const filteredGroups = useMemo(() => {
    const q = normalizeSearchText(searchQuery);
    if (!q) return navGroups;

    const topicMatches = (topic: Topic) =>
      normalizeSearchText(topic.title).includes(q) || normalizeSearchText(topic.id).includes(q);

    return navGroups
      .map((group): NavGroup => {
        if (!group.sections) {
          return { name: group.name, topics: group.topics.filter(topicMatches) };
        }

        const sections = group.sections
          .map(section => {
            const sectionMatches = normalizeSearchText(section.title).includes(q);
            return {
              ...section,
              topics: sectionMatches ? section.topics : section.topics.filter(topicMatches),
            };
          })
          .filter(section => section.topics.length > 0);

        return { name: group.name, sections };
      })
      .filter(group => getGroupTopics(group).length > 0);
  }, [navGroups, searchQuery]);

  const totalTopics = useMemo(
    () => navGroups.reduce((sum, group) => sum + getGroupTopics(group).length, 0),
    [navGroups]
  );

  const renderTopic = (topic: Topic) => {
    const isActive = currentTopic.id === topic.id;
    return (
      <li key={topic.id}>
        <button
          type="button"
          ref={isActive ? activeTopicRef : undefined}
          aria-current={isActive ? 'page' : undefined}
          onClick={() => {
            onSelectTopic(topic);
            setSearchQuery('');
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
            <span className="truncate">{topic.title}</span>
          )}
        </button>
      </li>
    );
  };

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
            const isCatCollapsed = Boolean(collapsedCategories[group.name]) && !isSearching;
            const isActiveCategory = currentTopic.category === group.name;
            const groupTopicCount = getGroupTopics(group).length;
            const categoryPanelId = `nav-group-${group.name.toLowerCase()}`;
            return (
              <div key={group.name} className="space-y-1">
                {/* Category Header */}
                {!collapsed ? (
                  <button
                    type="button"
                    onClick={() => toggleCategory(group.name)}
                    aria-expanded={!isCatCollapsed}
                    aria-controls={categoryPanelId}
                    className={`w-full flex items-center justify-between px-2 py-1 text-xs font-semibold uppercase tracking-wider transition-colors ${
                      isActiveCategory
                        ? 'text-[var(--accent)]'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <span className="text-[var(--accent)]">{CATEGORY_ICONS[group.name]}</span>
                      <span>{group.name}</span>
                    </div>
                    <div className="flex items-center gap-1">
                      <span className="text-[10px] bg-[var(--bg-tertiary)] text-[var(--text-muted)] px-1.5 py-0.5 rounded-full font-mono">
                        {groupTopicCount}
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
                    className={`flex justify-center py-2 rounded-md border-b border-[var(--border)] ${
                      isActiveCategory
                        ? 'text-[var(--accent)] bg-[var(--accent-subtle)]'
                        : 'text-[var(--text-muted)]'
                    }`}
                    title={isActiveCategory ? `${group.name} · ${currentTopic.title}` : group.name}
                  >
                    {CATEGORY_ICONS[group.name]}
                  </div>
                )}

                {/* Topics in category */}
                {(!isCatCollapsed || collapsed) && (
                  collapsed ? (
                    <ul className="space-y-0.5">
                      {getGroupTopics(group).map(renderTopic)}
                    </ul>
                  ) : group.sections ? (
                    <div id={categoryPanelId} className="space-y-0.5">
                      {group.sections.map(section => {
                        const key = sectionKey(group.name, section.id);
                        // Search temporarily reveals matches without changing the user's fold state.
                        const isSectionCollapsed = Boolean(collapsedSections[key]) && !isSearching;
                        const hasActiveTopic = isActiveCategory && currentTopic.section === section.title;
                        const sectionPanelId = `nav-section-${group.name.toLowerCase()}-${section.id}`;
                        return (
                          <div key={section.id}>
                            <button
                              type="button"
                              onClick={() => toggleSection(group.name, section.id)}
                              aria-expanded={!isSectionCollapsed}
                              aria-controls={sectionPanelId}
                              className={`w-full flex items-center justify-between gap-2 rounded-md pl-3 pr-2 py-1 mt-0.5 text-[10px] font-semibold uppercase tracking-wider transition-colors ${
                                hasActiveTopic
                                  ? 'text-[var(--accent)]'
                                  : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
                              }`}
                            >
                              <span className="truncate">{section.title}</span>
                              <span className="flex items-center gap-1 shrink-0">
                                <span className="font-mono font-medium">{section.topics.length}</span>
                                {isSectionCollapsed ? (
                                  <ChevronRight className="w-3 h-3 text-[var(--text-muted)]" />
                                ) : (
                                  <ChevronDown className="w-3 h-3 text-[var(--text-muted)]" />
                                )}
                              </span>
                            </button>
                            {!isSectionCollapsed && (
                              <ul
                                id={sectionPanelId}
                                className="space-y-0.5 ml-3 pl-1.5 border-l border-[var(--border)]"
                              >
                                {section.topics.map(renderTopic)}
                              </ul>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <ul id={categoryPanelId} className="space-y-0.5">
                      {group.topics.map(renderTopic)}
                    </ul>
                  )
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
              DSA &bull; LLD &bull; HLD &bull; AI
            </span>
          </div>
        )}
      </aside>
    </>
  );
};
