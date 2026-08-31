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

  /** Reader display preferences — see `src/quran/display.ts`. */
  quranArabicSize: 'quran.size.arabic',
  quranTranslationSize: 'quran.size.translation',
  quranTransliteration: 'quran.show.transliteration',
  quranVerseNumbers: 'quran.show.verseNumbers',
  quranWordByWord: 'quran.show.wordByWord',

  /**
   * Where the reader was left, per surah and overall — see
   * `src/quran/position.ts`. Both are JSON, and both are a convenience rather
   * than a record: the durable copy belongs in the writable user DB of spec
   * §4.4, which does not exist yet.
   */
  quranPositions: 'quran.positions',
  quranLastRead: 'quran.lastRead',

  /**
   * Counter preferences — see `src/dhikr/preferences.ts`. Not in the writable
   * user DB with the counts themselves: these change how the counter *feels*,
   * not what it recorded, and §4.4 keeps a settings mirror for backups anyway.
   */
  dhikrHaptics: 'dhikr.haptics',
  dhikrKeepAwake: 'dhikr.keepAwake',
  dhikrLastOpened: 'dhikr.lastOpened',

  /**
   * Whether the first run has been seen — see `src/onboarding/`. A preference
   * rather than a row, because the *result* of onboarding is already in the
   * writable DB (`profile`, `goals`) and this only records that the user has
   * been asked. It is set by skipping as much as by finishing: §6.12's flow
   * never blocks, so declining it is a completed answer.
   */
  onboardingSeen: 'onboarding.seen',
} as const;
