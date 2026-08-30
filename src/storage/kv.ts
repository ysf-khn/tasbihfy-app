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
} as const;
