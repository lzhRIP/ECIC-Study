export type ThemeId = 'paper' | 'light' | 'dark';

export const THEMES = {
  paper: { id: 'paper', name: '暖纸', description: '暖白背景', preview: '#fcfaf5', themeColor: '#f5f3ee' },
  light: { id: 'light', name: '浅白', description: '近白背景，搭配中性灰', preview: '#fcfcfc', themeColor: '#fcfcfc' },
  dark: { id: 'dark', name: '深色', description: '深色背景', preview: '#141310', themeColor: '#141310' },
} as const;

export function readTheme(storage?: Pick<Storage, 'getItem'>): ThemeId {
  try {
    const source = storage ?? (typeof window === 'undefined' ? undefined : window.localStorage);
    const saved = source?.getItem('theme') ?? null;
    if (saved === 'paper' || saved === 'light' || saved === 'dark') return saved;
    if (saved === null && source?.getItem('darkMode') === 'true') return 'dark';
  } catch {
    // Storage may be unavailable in the browser.
  }
  return 'paper';
}

export function persistTheme(theme: ThemeId, storage?: Pick<Storage, 'setItem'>): void {
  try {
    const target = storage ?? (typeof window === 'undefined' ? undefined : window.localStorage);
    target?.setItem('theme', theme);
  } catch {
    // The selected theme still applies for this session.
  }
}

export function applyTheme(
  theme: ThemeId,
  target = typeof document === 'undefined' ? undefined : document,
): void {
  if (!target) return;
  const root = target.documentElement;
  root.classList.toggle('dark', theme === 'dark');
  root.classList.toggle('theme-light', theme === 'light');
  root.dataset.theme = theme;
  root.style.colorScheme = theme === 'dark' ? 'dark' : 'light';
  target.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEMES[theme].themeColor);
}
