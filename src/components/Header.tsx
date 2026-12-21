import React, { useEffect, useState } from 'react';
import { AppTheme, Topic } from '../types';
import { ThemeSelector } from './ThemeSelector';
import { Menu, Home, ChevronRight } from 'lucide-react';

interface HeaderProps {
  currentTopic: Topic;
  sidebarCollapsed: boolean;
  currentTheme: AppTheme;
  onSelectTheme: (theme: AppTheme) => void;
  onOpenMobileSidebar: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  currentTopic,
  sidebarCollapsed,
  currentTheme,
  onSelectTheme,
  onOpenMobileSidebar
}) => {
  const [scrollPercent, setScrollPercent] = useState(0);

  useEffect(() => {
    const handleScroll = () => {
      const totalHeight = document.documentElement.scrollHeight - window.innerHeight;
      if (totalHeight <= 0) {
        setScrollPercent(0);
        return;
      }
      const progress = Math.min(100, Math.max(0, (window.scrollY / totalHeight) * 100));
      setScrollPercent(progress);
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  return (
    <header
      className={`fixed top-0 left-0 right-0 z-30 h-14 bg-[var(--bg-primary)]/85 backdrop-blur-md border-b border-[var(--border)] flex items-center justify-between px-4 lg:px-6 transition-all duration-200
        ${sidebarCollapsed ? 'lg:left-16' : 'lg:left-72'}
      `}
    >
      {/* Scroll Progress Bar */}
      <div
        className="absolute bottom-0 left-0 h-[2px] bg-[var(--accent)] transition-all duration-75"
        style={{ width: `${scrollPercent}%` }}
      />

      {/* Left side: Mobile Toggle & Breadcrumbs */}
      <div className="flex items-center gap-3 overflow-hidden">
        <button
          onClick={onOpenMobileSidebar}
          className="lg:hidden p-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)] rounded-md transition-colors"
          title="Open Menu"
        >
          <Menu className="w-5 h-5" />
        </button>

        <nav className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)] truncate">
          <span className="flex items-center gap-1 hover:text-[var(--text-primary)] transition-colors">
            <Home className="w-3.5 h-3.5" />
            <span>Home</span>
          </span>
          <ChevronRight className="w-3 h-3 shrink-0" />
          <span className="font-medium text-[var(--text-secondary)]">{currentTopic.category}</span>
          {currentTopic.section && (
            <>
              <ChevronRight className="w-3 h-3 shrink-0 hidden sm:block" />
              <span className="hidden sm:inline font-medium text-[var(--text-secondary)]">{currentTopic.section}</span>
            </>
          )}
          <ChevronRight className="w-3 h-3 shrink-0" />
          <span className="text-[var(--text-primary)] font-semibold truncate">{currentTopic.title}</span>
        </nav>
      </div>

      {/* Right side: Category badge, Reading progress & Theme Selector */}
      <div className="flex items-center gap-3 shrink-0">
        <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-mono font-medium bg-[var(--bg-tertiary)] text-[var(--accent)] border border-[var(--border)]">
          {currentTopic.category}
        </span>
        <span className="text-[11px] font-mono text-[var(--text-muted)] hidden md:inline">
          {Math.round(scrollPercent)}% read
        </span>
        
        {/* Modern Theme Switcher */}
        <ThemeSelector currentTheme={currentTheme} onSelectTheme={onSelectTheme} />
      </div>
    </header>
  );
};
