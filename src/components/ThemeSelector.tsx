import React, { useState, useRef, useEffect } from 'react';
import { AppTheme } from '../types';
import { THEMES } from '../data/themes';
import { Palette, Check } from 'lucide-react';

interface ThemeSelectorProps {
  currentTheme: AppTheme;
  onSelectTheme: (theme: AppTheme) => void;
}

export const ThemeSelector: React.FC<ThemeSelectorProps> = ({
  currentTheme,
  onSelectTheme,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const activeTheme = THEMES.find(t => t.id === currentTheme) || THEMES[0];

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isOpen]);

  return (
    <div className="relative" ref={containerRef}>
      <button
        id="theme-selector-btn"
        onClick={() => setIsOpen(prev => !prev)}
        className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)]/70 transition-all border border-[var(--border)]"
        title="Change theme"
        aria-label="Change theme"
        aria-expanded={isOpen}
      >
        <Palette className="w-3.5 h-3.5 text-[var(--accent)]" />
        <span className="hidden sm:inline text-[var(--text-primary)]">{activeTheme.name}</span>
        <span
          className="w-2.5 h-2.5 rounded-full border border-white/20 shrink-0"
          style={{ backgroundColor: activeTheme.accentColor }}
        />
      </button>

      {isOpen && (
        <div
          id="theme-dropdown-menu"
          className="absolute right-0 mt-2 w-64 p-1.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border)] shadow-xl z-50 animate-in fade-in zoom-in-95 duration-100 backdrop-blur-md"
        >
          <div className="px-3 py-1.5 text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)] border-b border-[var(--border)] mb-1">
            Visual Themes
          </div>
          <div className="space-y-1">
            {THEMES.map(theme => {
              const isSelected = theme.id === currentTheme;
              return (
                <button
                  key={theme.id}
                  id={`theme-opt-${theme.id}`}
                  onClick={() => {
                    onSelectTheme(theme.id);
                    setIsOpen(false);
                  }}
                  className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-left text-xs transition-all ${
                    isSelected
                      ? 'bg-[var(--bg-tertiary)] text-[var(--text-primary)] font-semibold'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)]/50'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="w-3.5 h-3.5 rounded-full shrink-0 border border-white/25 shadow-xs"
                      style={{ backgroundColor: theme.accentColor }}
                    />
                    <div className="truncate">
                      <div className="font-medium text-[13px] leading-tight">{theme.name}</div>
                      <div className="text-[11px] text-[var(--text-muted)] truncate">{theme.description}</div>
                    </div>
                  </div>
                  {isSelected && (
                    <Check className="w-4 h-4 text-[var(--accent)] shrink-0 ml-2" />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
