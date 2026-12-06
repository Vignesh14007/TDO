import React, { createContext, useContext, useEffect, useState } from 'react';

type Theme = 'light' | 'dark';
/** What the user chose; 'system' follows the OS. */
export type ThemePreference = Theme | 'system';

interface ThemeContextType {
  /** The theme in effect right now. */
  theme: Theme;
  preference: ThemePreference;
  toggleTheme: () => void;
  setTheme: (theme: Theme) => void;
  setPreference: (preference: ThemePreference) => void;
}

// Keep in sync with the inline script in index.html, which applies the theme before React mounts.
const STORAGE_KEY = 'tdo_theme';
const GROUND = { light: '#EDEFF3', dark: '#141A26' } as const;

const darkQuery = () => window.matchMedia('(prefers-color-scheme: dark)');

const readSavedTheme = (): Theme | null => {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved === 'dark' || saved === 'light' ? saved : null;
  } catch {
    return null;
  }
};

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [theme, setThemeState] = useState<Theme>(
    () => readSavedTheme() ?? (darkQuery().matches ? 'dark' : 'light')
  );
  const [preference, setPreferenceState] = useState<ThemePreference>(() => readSavedTheme() ?? 'system');

  // Apply the theme to <html> and the browser chrome.
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', GROUND[theme]);
  }, [theme]);

  // Until the user picks a theme, follow the system setting live.
  useEffect(() => {
    const query = darkQuery();
    const onChange = (e: MediaQueryListEvent) => {
      if (readSavedTheme() === null) setThemeState(e.matches ? 'dark' : 'light');
    };
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  // Only an explicit choice is persisted.
  const setTheme = (newTheme: Theme) => {
    try {
      localStorage.setItem(STORAGE_KEY, newTheme);
    } catch {
      // Storage unavailable (private mode): theme still applies for this session.
    }
    setThemeState(newTheme);
    setPreferenceState(newTheme);
  };

  // 'system' forgets the saved choice, so the listener above follows the OS again.
  const setPreference = (next: ThemePreference) => {
    if (next !== 'system') {
      setTheme(next);
      return;
    }
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Storage unavailable: nothing saved to forget.
    }
    setPreferenceState('system');
    setThemeState(darkQuery().matches ? 'dark' : 'light');
  };

  const toggleTheme = () => setTheme(theme === 'light' ? 'dark' : 'light');

  return (
    <ThemeContext.Provider value={{ theme, preference, toggleTheme, setTheme, setPreference }}>
      {children}
    </ThemeContext.Provider>
  );
};

export const useTheme = (): ThemeContextType => {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
};
