/**
 * Which mushaf layout is active, and which of the reader's two views is showing
 * (spec §6.11).
 *
 * Both are preferences rather than route state, and deliberately so: **page
 * mode is a second view, not a second reader**. Same tab, same last-read
 * pointer, same bookmarks, same playback engine — a mode toggle in the reader
 * header flips between them, and switching lands on the same ayah rather than
 * at the top of the surah. Making it a route would fork all of that.
 *
 * Stored by layout **key**, never by `mushaf_layouts.id` — ids are assigned at
 * build time and a rebuild can renumber them, which is the same rule
 * `preferences.ts` follows for translations.
 */

import { useCallback, useMemo } from 'react';
import { useMMKVString } from 'react-native-mmkv';

import { kv, KV_KEYS } from '@/storage/kv';

import { useQuranDb } from './db';
import { getLayout, getLayouts } from './queries';
import type { MushafLayout } from './types';

/** The reader's two views (§6.11). */
export type ReaderMode = 'translation' | 'page';

export interface LayoutSettings {
  /**
   * The active layout, or null when none is bundled — stage 1 is one downloaded
   * file (`data/README.md`), and a build without it is a working app with the
   * page features switched off. Every page control checks this once.
   */
  layout: MushafLayout | null;
  /** Every bundled layout, for the picker. Empty until stage 1 lands. */
  available: MushafLayout[];
  setLayoutKey: (key: string) => void;

  mode: ReaderMode;
  setMode: (next: ReaderMode) => void;
  /**
   * Whether page mode can be entered at all. False with no layout, and the
   * toggle is hidden rather than disabled — an inert control is a worse answer
   * than no control.
   */
  canReadPages: boolean;
}

export function useLayoutSettings(): LayoutSettings {
  const db = useQuranDb();
  const available = useMemo(() => getLayouts(db), [db]);

  const [storedKey, setStoredKey] = useMMKVString(KV_KEYS.quranLayout, kv);
  const [storedMode, setStoredMode] = useMMKVString(KV_KEYS.quranReaderMode, kv);

  const layout = useMemo(() => getLayout(db, storedKey), [db, storedKey]);
  const canReadPages = layout !== null;

  return {
    layout,
    available,
    setLayoutKey: useCallback((key: string) => setStoredKey(key), [setStoredKey]),

    // Translation view is the default and the fallback: it is the accessible
    // path (§6.11 — a screen reader gets nothing from a page of glyphs), so a
    // stored `page` with no layout behind it must not strand anyone there.
    mode: storedMode === 'page' && canReadPages ? 'page' : 'translation',
    setMode: useCallback((next: ReaderMode) => setStoredMode(next), [setStoredMode]),
    canReadPages,
  };
}
