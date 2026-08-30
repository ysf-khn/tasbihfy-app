import { createContext, use, useCallback, useMemo, useState, type ReactNode } from 'react';
import { useColorScheme } from 'react-native';

import { kv, KV_KEYS } from '@/storage/kv';

import { palettes, type ColorMode, type ColorTokens } from './palette';

export type ThemePreference = 'system' | 'light' | 'dark';

type ThemeContextValue = {
  colors: ColorTokens;
  /** The mode actually being rendered, after resolving `system`. */
  mode: ColorMode;
  preference: ThemePreference;
  setPreference: (next: ThemePreference) => void;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

function readStoredPreference(): ThemePreference {
  const stored = kv.getString(KV_KEYS.themePreference);
  return stored === 'light' || stored === 'dark' ? stored : 'system';
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const systemScheme = useColorScheme();
  const [preference, setPreferenceState] = useState<ThemePreference>(readStoredPreference);

  const setPreference = useCallback((next: ThemePreference) => {
    kv.set(KV_KEYS.themePreference, next);
    setPreferenceState(next);
  }, []);

  const mode: ColorMode =
    preference === 'system' ? (systemScheme === 'dark' ? 'dark' : 'light') : preference;

  const value = useMemo<ThemeContextValue>(
    () => ({ colors: palettes[mode], mode, preference, setPreference }),
    [mode, preference, setPreference]
  );

  return <ThemeContext value={value}>{children}</ThemeContext>;
}

export function useTheme(): ThemeContextValue {
  const value = use(ThemeContext);
  if (!value) throw new Error('useTheme must be used inside <ThemeProvider>');
  return value;
}

/** Convenience for the common case of only needing the tokens. */
export function useColors(): ColorTokens {
  return useTheme().colors;
}
