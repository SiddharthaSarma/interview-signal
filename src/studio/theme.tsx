import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

export type StudioTheme = 'day' | 'night';

/**
 * Only explicit user choices live under this key. The old `signal:theme` key
 * was written automatically on every visit, so a legacy `day` cannot be told
 * apart from the old default; those users now follow the system theme. A
 * legacy `night` could only have come from a user toggle, so it is preserved.
 */
export const THEME_KEY = 'signal:theme:v2';
const LEGACY_THEME_KEY = 'signal:theme';
export const SYSTEM_DARK_QUERY = '(prefers-color-scheme: dark)';

/** Resolve the OS color scheme. Keep in sync with the pre-paint script in index.html. */
export function detectSystemTheme(): StudioTheme {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return 'day';
  return window.matchMedia(SYSTEM_DARK_QUERY).matches ? 'night' : 'day';
}

function loadSavedTheme(): StudioTheme | null {
  if (typeof window === 'undefined') return null;
  try {
    const saved = window.localStorage.getItem(THEME_KEY);
    if (saved === 'day' || saved === 'night') return saved;
    return window.localStorage.getItem(LEGACY_THEME_KEY) === 'night' ? 'night' : null;
  } catch {
    return null;
  }
}

function saveThemeChoice(theme: StudioTheme) {
  try {
    window.localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Storage unavailable (private mode/quota): the choice lasts for this tab.
  }
}

interface ThemeContextValue {
  theme: StudioTheme;
  setTheme: (theme: StudioTheme) => void;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [themeChoice, setThemeChoice] = useState<StudioTheme | null>(loadSavedTheme);
  const [systemTheme, setSystemTheme] = useState<StudioTheme>(detectSystemTheme);
  const theme = themeChoice ?? systemTheme;

  // Follow live OS color-scheme changes until the user makes an explicit choice.
  useEffect(() => {
    if (themeChoice || typeof window.matchMedia !== 'function') return;
    const media = window.matchMedia(SYSTEM_DARK_QUERY);
    const sync = (matches: boolean) => setSystemTheme(matches ? 'night' : 'day');
    const onChange = (event: MediaQueryListEvent) => sync(event.matches);
    sync(media.matches);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, [themeChoice]);

  useEffect(() => {
    document.documentElement.setAttribute('data-mode', theme);
    return () => {
      document.documentElement.removeAttribute('data-mode');
    };
  }, [theme]);

  const setTheme = useCallback((next: StudioTheme) => {
    setThemeChoice(next);
    saveThemeChoice(next);
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme(theme === 'day' ? 'night' : 'day');
  }, [theme, setTheme]);

  const value = useMemo<ThemeContextValue>(
    () => ({ theme, setTheme, toggleTheme }),
    [theme, setTheme, toggleTheme]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside ThemeProvider');
  return ctx;
}
