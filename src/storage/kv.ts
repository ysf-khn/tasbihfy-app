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
   * Which mushaf page layout is active, and which of the reader's two views is
   * showing — see `src/quran/layout.ts`. The layout is stored by manifest
   * **key**, never by `mushaf_layouts.id`, for the same reason translations are.
   */
  quranLayout: 'quran.layout',
  quranReaderMode: 'quran.readerMode',

  /**
   * Reader audio preferences — see `src/audio/preferences.ts`. The reciter, the
   * speed, the repeat mode and whether the reader follows the recitation. What
   * has actually been *listened to* is in the ledger, not here.
   */
  audioReciter: 'audio.reciter',
  audioSpeed: 'audio.speed',
  audioRepeat: 'audio.repeat',
  audioAutoScroll: 'audio.autoScroll',
  audioWordHighlight: 'audio.wordHighlight',
  /**
   * Whether the full player shows §6.9's text panel instead of the artwork.
   * "State (text vs artwork) is remembered" is the spec's wording, and this is
   * a preference about a surface rather than a record of anything.
   */
  audioTextPanel: 'audio.textPanel',

  /**
   * Download manager preferences — see `src/packs/` (spec §4.3). "Wi-Fi only"
   * is a preference about the network, not about the packs, which is why it
   * lives here and the pack inventory lives on disk.
   */
  packsWifiOnly: 'packs.wifiOnly',
  /** Which tafsir the reader opens by default, by pack id. */
  tafsirDefault: 'tafsir.default',

  /**
   * Counter preferences — see `src/dhikr/preferences.ts`. Not in the writable
   * user DB with the counts themselves: these change how the counter *feels*,
   * not what it recorded, and §4.4 keeps a settings mirror for backups anyway.
   */
  dhikrHaptics: 'dhikr.haptics',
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
