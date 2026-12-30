import { type Theme, themes } from './colors';

export * from './colors';
export * from './tokens';

const dark = themes.dark;

export function useTheme(): Theme {
  return dark;
}

export function themed<T>(make: (theme: Theme) => T): () => T {
  let sheet: T | null = null;
  return function useThemed(): T {
    if (sheet === null) sheet = make(dark);
    return sheet;
  };
}
