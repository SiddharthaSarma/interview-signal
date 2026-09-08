import React, { useEffect, useState, useCallback } from 'react';
import { NAV_GROUPS, TOPICS, fetchTopicContent } from './data/topics';
import { TOCHeading, Topic, AppTheme } from './types';
import { Sidebar } from './components/Sidebar';
import { Header } from './components/Header';
import { TableOfContents } from './components/TableOfContents';
import { MarkdownViewer } from './components/MarkdownViewer';
import { NewsFeedInteractive } from './components/NewsFeedInteractive';
import { Loader2, AlertCircle, RefreshCw, Sparkles, BookOpen } from 'lucide-react';

export const App: React.FC = () => {
  const [currentTopic, setCurrentTopic] = useState<Topic>(() => {
    const hash = window.location.hash.replace('#', '');
    const found = TOPICS.find(t => t.id === hash);
    return found || TOPICS.find(t => t.id === 'graphs') || TOPICS[0];
  });

  const [theme, setTheme] = useState<AppTheme>(() => {
    try {
      const saved = localStorage.getItem('app-theme') as AppTheme;
      if (saved && ['midnight', 'linear', 'emerald', 'amber', 'nord'].includes(saved)) {
        return saved;
      }
    } catch {}
    return 'midnight';
  });

  const [content, setContent] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('sidebar-collapsed') === '1';
    } catch {
      return false;
    }
  });

  const [tocCollapsed, setTocCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('toc-collapsed') === '1';
    } catch {
      return false;
    }
  });

  const [mobileOpen, setMobileOpen] = useState<boolean>(false);
  const [headings, setHeadings] = useState<TOCHeading[]>([]);
  const [feedViewMode, setFeedViewMode] = useState<'interactive' | 'notes'>('interactive');

  const isNewsFeedTopic = ['newsfeed', 'hld-design-news-feed', 'hld-design-instagram'].includes(currentTopic.id);

  // Apply data-theme attribute on document root and body
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    document.body.setAttribute('data-theme', theme);
    try {
      localStorage.setItem('app-theme', theme);
    } catch {}
  }, [theme]);

  // Load content whenever currentTopic changes
  const loadContent = useCallback(async (topic: Topic) => {
    setLoading(true);
    setError(null);
    try {
      const text = await fetchTopicContent(topic);
      setContent(text);
      window.scrollTo(0, 0);
    } catch (err: any) {
      setError(err?.message || 'Failed to load topic notes');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadContent(currentTopic);
  }, [currentTopic, loadContent]);

  // Handle browser back/forward and hash changes
  useEffect(() => {
    const onHashChange = () => {
      const hash = window.location.hash.replace('#', '');
      if (!hash) return;

      // Check if hash is a topic id
      const found = TOPICS.find(t => t.id === hash);
      if (found && found.id !== currentTopic.id) {
        setCurrentTopic(found);
      } else {
        // Might be in-page heading anchor
        const el = document.getElementById(hash);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }
    };

    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [currentTopic.id]);

  const handleSelectTopic = (topic: Topic) => {
    setCurrentTopic(topic);
    window.location.hash = topic.id;
  };

  const handleNavigateTopicByPath = (path: string) => {
    const filename = path.split('/').pop();
    const found = TOPICS.find(t => t.path.split('/').pop() === filename);
    if (found) {
      handleSelectTopic(found);
    }
  };

  const toggleSidebar = () => {
    setSidebarCollapsed(prev => {
      const next = !prev;
      try {
        localStorage.setItem('sidebar-collapsed', next ? '1' : '0');
      } catch {}
      return next;
    });
  };

  const toggleToc = () => {
    setTocCollapsed(prev => {
      const next = !prev;
      try {
        localStorage.setItem('toc-collapsed', next ? '1' : '0');
      } catch {}
      return next;
    });
  };

  const handleSelectHeading = (id: string) => {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div className="min-h-screen bg-[var(--bg-primary)] text-[var(--text-primary)] flex flex-col transition-colors duration-250">
      {/* Top Header */}
      <Header
        currentTopic={currentTopic}
        sidebarCollapsed={sidebarCollapsed}
        tocCollapsed={tocCollapsed}
        currentTheme={theme}
        onSelectTheme={setTheme}
        onOpenMobileSidebar={() => setMobileOpen(true)}
      />

      <div className="flex flex-1 pt-14">
        {/* Left Sidebar Navigation */}
        <Sidebar
          navGroups={NAV_GROUPS}
          currentTopic={currentTopic}
          onSelectTopic={handleSelectTopic}
          collapsed={sidebarCollapsed}
          onToggleCollapse={toggleSidebar}
          mobileOpen={mobileOpen}
          onCloseMobile={() => setMobileOpen(false)}
        />

        {/* Center Main Content Area */}
        <main
          className={`flex-1 min-w-0 transition-all duration-200 py-6
            ${sidebarCollapsed ? 'lg:pl-16' : 'lg:pl-72'}
            ${tocCollapsed ? 'xl:pr-12' : 'xl:pr-64'}
          `}
        >
          {loading && (
            <div className="flex flex-col items-center justify-center min-h-[50vh] gap-3 text-[var(--text-muted)]">
              <Loader2 className="w-8 h-8 animate-spin text-[var(--accent)]" />
              <p className="text-sm font-medium">Loading {currentTopic.title}...</p>
            </div>
          )}

          {error && (
            <div className="max-w-xl mx-auto my-12 p-6 rounded-xl bg-[var(--bg-secondary)] border border-red-500/30 text-center space-y-3 shadow-lg">
              <AlertCircle className="w-8 h-8 text-red-400 mx-auto" />
              <h3 className="text-base font-semibold text-[var(--text-primary)]">Error Loading Content</h3>
              <p className="text-xs text-[var(--text-muted)]">{error}</p>
              <button
                onClick={() => loadContent(currentTopic)}
                className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg bg-[var(--accent)] hover:opacity-90 text-[var(--bg-primary)] text-xs font-bold transition-all shadow-xs"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Retry</span>
              </button>
            </div>
          )}

          {!loading && !error && (
            <>
              {isNewsFeedTopic && (
                <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 mb-4">
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 p-2 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border)] shadow-xs">
                    <div className="flex items-center gap-1.5 bg-[var(--bg-tertiary)]/70 p-1 rounded-xl">
                      <button
                        onClick={() => setFeedViewMode('interactive')}
                        className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                          feedViewMode === 'interactive'
                            ? 'bg-[var(--accent)] text-[var(--bg-primary)] shadow-sm font-bold'
                            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>Interactive Feed & Image Uploader</span>
                      </button>
                      <button
                        onClick={() => setFeedViewMode('notes')}
                        className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                          feedViewMode === 'notes'
                            ? 'bg-[var(--accent)] text-[var(--bg-primary)] shadow-sm font-bold'
                            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        <BookOpen className="w-3.5 h-3.5" />
                        <span>System Design Notes & Calculations</span>
                      </button>
                    </div>
                    <div className="flex items-center gap-2 px-2 text-[11px] text-[var(--text-muted)] font-mono">
                      <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                      <span>Direct-to-S3 Upload Simulator</span>
                    </div>
                  </div>
                </div>
              )}

              {isNewsFeedTopic && feedViewMode === 'interactive' ? (
                <div className="px-4 sm:px-6 lg:px-8">
                  <NewsFeedInteractive />
                </div>
              ) : (
                <MarkdownViewer
                  content={content}
                  topic={currentTopic}
                  currentTheme={theme}
                  onHeadingsExtracted={setHeadings}
                  onNavigateTopicByPath={handleNavigateTopicByPath}
                />
              )}
            </>
          )}
        </main>

        {/* Right Table of Contents */}
        <TableOfContents
          headings={headings}
          collapsed={tocCollapsed}
          onToggleCollapse={toggleToc}
          onSelectHeading={handleSelectHeading}
        />
      </div>
    </div>
  );
};

export default App;
