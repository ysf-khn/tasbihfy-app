import { createMMKV } from 'react-native-mmkv';

/**
 * Fast key-value prefs (spec §3): settings, last-read pointer, feature flags.
 * Anything that must survive a restore lives in the SQLite user DB instead and
 * is mirrored here — see `settings_snapshot` in spec §4.4.
 *
 * MMKV stores under `$(Documents)/mmkv/` by default, so OS device backups carry
 * prefs for free. When the iOS widgets land (spec §8) this instance will need an
 * App Group so the widget extension can read the same store.
 */
export const kv = createMMKV({ id: 'tasbihfy.prefs' });

export const KV_KEYS = {
  themePreference: 'theme.preference',

  /**
   * MD5 of the `quran.db` asset that was last copied out of the bundle. Not a
   * preference — it is how `src/quran/db.tsx` knows an app update shipped a new
   * corpus without re-copying 38.8 MB on every launch.
   */
  quranDbStamp: 'quran.db.stamp',

  /** Reading preferences — see `src/quran/preferences.ts`. */
  quranScript: 'quran.script',
  quranTranslations: 'quran.translations',
} as const;
