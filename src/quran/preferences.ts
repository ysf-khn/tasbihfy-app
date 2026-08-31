/**
 * Reading preferences — which script, which translations (spec §4.2, §6.4).
 *
 * These are the inputs every read in `queries.ts` takes, so they live with the
 * data layer rather than in a settings screen.
 *
 * Persisted in MMKV via its own hooks rather than a React context: the reader,
 * the settings drawer and the share-card builder all need the same values, and
 * MMKV already broadcasts changes to every subscriber. Translations are stored
 * by **key**, never by `translation_sources.id` — ids are assigned at build
 * time and would silently point at a different translation after a rebuild.
 */

import { getLocales } from 'expo-localization';
import { useCallback, useMemo } from 'react';
import { useMMKVString } from 'react-native-mmkv';

import { kv, KV_KEYS } from '@/storage/kv';

import { useQuranDb } from './db';
import { getTranslationSources } from './queries';
import { ARABIC_SCRIPTS, type ArabicScript, type TranslationSource } from './types';

/**
 * Spec §4.2: IndoPak is the default script across the subcontinent, Uthmani
 * everywhere else. A default, not a lock — the script picker overrides it.
 */
const INDOPAK_REGIONS = new Set(['PK', 'IN', 'BD', 'LK', 'NP', 'AF']);

/** Saheeh International is the English default and the fallback for everyone. */
export const DEFAULT_TRANSLATION_KEY = 'translation.en.saheeh';

/** The bundled translation per launch market (spec §4.2). */
const TRANSLATION_BY_LANGUAGE: Record<string, string> = {
  ur: 'translation.ur.junagarhi',
  tr: 'translation.tr.diyanet',
  id: 'translation.id.kemenag',
};

function isArabicScript(value: string | undefined): value is ArabicScript {
  return value !== undefined && ARABIC_SCRIPTS.includes(value as ArabicScript);
}

/** The script this device starts on, from its region. */
export function defaultScript(): ArabicScript {
  const region = getLocales()[0]?.regionCode;
  return region && INDOPAK_REGIONS.has(region) ? 'indopak' : 'uthmani';
}

/** The translation this device starts with, from its language. */
export function defaultTranslationKeys(): string[] {
  const language = getLocales()[0]?.languageCode;
  const preferred = language ? TRANSLATION_BY_LANGUAGE[language] : undefined;
  return [preferred ?? DEFAULT_TRANSLATION_KEY];
}

export interface ReadingSettings {
  script: ArabicScript;
  setScript: (next: ArabicScript) => void;
  /** Chosen sources, resolved and in display order. Never empty. */
  translations: TranslationSource[];
  /** Their ids, ready to hand to `ReadOptions.translations`. */
  translationIds: number[];
  setTranslationKeys: (keys: readonly string[]) => void;
  /** Everything bundled, for the translations picker. */
  available: TranslationSource[];
}

export function useReadingSettings(): ReadingSettings {
  const db = useQuranDb();
  const available = useMemo(() => getTranslationSources(db), [db]);

  const [storedScript, setStoredScript] = useMMKVString(KV_KEYS.quranScript, kv);
  const [storedTranslations, setStoredTranslations] = useMMKVString(
    KV_KEYS.quranTranslations,
    kv
  );

  const script = isArabicScript(storedScript) ? storedScript : defaultScript();

  const translations = useMemo(() => {
    const keys = storedTranslations
      ? storedTranslations.split(',').filter(Boolean)
      : defaultTranslationKeys();

    const resolved = keys
      .map((key) => available.find((source) => source.key === key))
      .filter((source): source is TranslationSource => source !== undefined);

    // A stored key can go missing if a build drops a translation. Falling back
    // to the English default — and to whatever is there if even that is gone —
    // keeps the reader from rendering ayahs with no translation at all.
    if (resolved.length > 0) return resolved;
    const fallback =
      available.find((source) => source.key === DEFAULT_TRANSLATION_KEY) ?? available[0];
    return fallback ? [fallback] : [];
  }, [storedTranslations, available]);

  const translationIds = useMemo(
    () => translations.map((source) => source.id),
    [translations]
  );

  const setScript = useCallback(
    (next: ArabicScript) => setStoredScript(next),
    [setStoredScript]
  );

  const setTranslationKeys = useCallback(
    (keys: readonly string[]) => setStoredTranslations(keys.join(',')),
    [setStoredTranslations]
  );

  return { script, setScript, translations, translationIds, setTranslationKeys, available };
}
