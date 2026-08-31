/**
 * Reader display preferences (spec §6.4's settings drawer, §6.8's settings
 * screen).
 *
 * Kept apart from `preferences.ts` on purpose. Those settings — script,
 * translations — are *query inputs*: change one and a different row comes back
 * from the database. These change only how the same row is drawn, so nothing
 * here belongs in a `ReadOptions`.
 *
 * Backed by MMKV directly rather than a context, for the same reason as
 * `preferences.ts`: the reader, the settings sheet, and later the share-card
 * builder all read the same values, and MMKV already notifies every subscriber.
 */

import { useCallback } from 'react';
import { useMMKVBoolean, useMMKVNumber } from 'react-native-mmkv';

import { kv, KV_KEYS } from '@/storage/kv';
import {
  ARABIC_SIZE_STEPS,
  DEFAULT_ARABIC_SIZE_STEP,
  DEFAULT_TRANSLATION_SIZE_STEP,
  TRANSLATION_SIZE_STEPS,
} from '@/theme/typography';

export interface DisplaySettings {
  /** Index into `ARABIC_SIZE_STEPS`. */
  arabicSizeStep: number;
  /** The point size that step resolves to. */
  arabicSize: number;
  setArabicSizeStep: (step: number) => void;

  translationSizeStep: number;
  translationSize: number;
  setTranslationSizeStep: (step: number) => void;

  showTransliteration: boolean;
  setShowTransliteration: (next: boolean) => void;

  /** The star-8 ayah marker. The ayah text itself never carries the number. */
  showVerseNumbers: boolean;
  setShowVerseNumbers: (next: boolean) => void;

  showWordByWord: boolean;
  setShowWordByWord: (next: boolean) => void;
}

/** Keeps a stored step in range if the size scale is ever changed. */
function clampStep(stored: number | undefined, fallback: number, steps: readonly number[]): number {
  if (stored === undefined || !Number.isInteger(stored)) return fallback;
  return Math.min(Math.max(stored, 0), steps.length - 1);
}

export function useDisplaySettings(): DisplaySettings {
  const [storedArabic, setStoredArabic] = useMMKVNumber(KV_KEYS.quranArabicSize, kv);
  const [storedTranslation, setStoredTranslation] = useMMKVNumber(
    KV_KEYS.quranTranslationSize,
    kv
  );
  const [transliteration, setTransliteration] = useMMKVBoolean(KV_KEYS.quranTransliteration, kv);
  const [verseNumbers, setVerseNumbers] = useMMKVBoolean(KV_KEYS.quranVerseNumbers, kv);
  const [wordByWord, setWordByWord] = useMMKVBoolean(KV_KEYS.quranWordByWord, kv);

  const arabicSizeStep = clampStep(storedArabic, DEFAULT_ARABIC_SIZE_STEP, ARABIC_SIZE_STEPS);
  const translationSizeStep = clampStep(
    storedTranslation,
    DEFAULT_TRANSLATION_SIZE_STEP,
    TRANSLATION_SIZE_STEPS
  );

  return {
    arabicSizeStep,
    arabicSize: ARABIC_SIZE_STEPS[arabicSizeStep],
    setArabicSizeStep: useCallback(
      (step: number) => setStoredArabic(clampStep(step, DEFAULT_ARABIC_SIZE_STEP, ARABIC_SIZE_STEPS)),
      [setStoredArabic]
    ),

    translationSizeStep,
    translationSize: TRANSLATION_SIZE_STEPS[translationSizeStep],
    setTranslationSizeStep: useCallback(
      (step: number) =>
        setStoredTranslation(clampStep(step, DEFAULT_TRANSLATION_SIZE_STEP, TRANSLATION_SIZE_STEPS)),
      [setStoredTranslation]
    ),

    // Transliteration is off by default: it is a learning aid, and showing it to
    // everyone triples the height of every ayah.
    showTransliteration: transliteration ?? false,
    setShowTransliteration: setTransliteration,

    showVerseNumbers: verseNumbers ?? true,
    setShowVerseNumbers: setVerseNumbers,

    showWordByWord: wordByWord ?? false,
    setShowWordByWord: setWordByWord,
  };
}
