import { createContext, useContext, useEffect, useState, useMemo, type ReactNode } from 'react';
import { getCommanderLogoDataUri } from '@/lib/commanderLogo';

export type VisualTheme = 'lumina' | 'deepspace' | 'clean';
export type Theme = VisualTheme | 'auto';
interface ThemeContextType {
  theme: Theme;
  resolvedTheme: VisualTheme;
  setTheme: (theme: Theme) => void;
}

const STORAGE_KEY = 'appearance';
const VALID_THEMES: Theme[] = ['lumina', 'deepspace', 'clean', 'auto'];
function getInitialTheme(): Theme {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved && VALID_THEMES.includes(saved as Theme)) {
      return saved as Theme;
    }
    const legacy = localStorage.getItem('komari-theme');
    if (legacy === 'night') {
      return 'deepspace';
    }
  } catch { /* ignore */ }
  return 'clean';
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);
export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>(getInitialTheme);
  const [systemDark, setSystemDark] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : false,
  );
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);
  const resolvedTheme: VisualTheme = useMemo(() => {
    if (theme === 'auto') {
      return systemDark ? 'deepspace' : 'lumina';
    }
    return theme;
  }, [theme, systemDark]);
  useEffect(() => {
    const root = document.documentElement;
    root.removeAttribute('data-theme');
    root.classList.remove('dark');
    if (resolvedTheme === 'deepspace') {
      root.setAttribute('data-theme', 'deepspace');
      root.classList.add('dark');
    } else if (resolvedTheme === 'clean') {
      root.setAttribute('data-theme', 'clean');
    }
    const themeColor =
      resolvedTheme === 'deepspace' ? '#0a0e1a' :
      resolvedTheme === 'clean'     ? '#fcfcfd' :
      '#f4f6f9';
    let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (!meta) {
      meta = document.createElement('meta');
      meta.setAttribute('name', 'theme-color');
      document.head.appendChild(meta);
    }
    meta.setAttribute('content', themeColor);
    const logoHref = getCommanderLogoDataUri(resolvedTheme);
    document.querySelectorAll<HTMLLinkElement>('link[rel~="icon"]').forEach((link) => {
      link.href = logoHref;
      link.type = 'image/svg+xml';
    });
    localStorage.setItem(STORAGE_KEY, theme);
    try {
      localStorage.removeItem('komari-theme');
    } catch { /* ignore */ }
  }, [theme, resolvedTheme]);
  useEffect(() => {
    const root = document.documentElement;
    const apply = () => {
      if (document.hidden) {
        root.setAttribute('data-page-hidden', '');
      } else {
        root.removeAttribute('data-page-hidden');
      }
    };
    apply();
    document.addEventListener('visibilitychange', apply);
    return () => document.removeEventListener('visibilitychange', apply);
  }, []);
  return (
    <ThemeContext.Provider value={{ theme, resolvedTheme, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (context === undefined) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
}
