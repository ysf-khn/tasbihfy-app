/**
 * How the counter feels (spec §6.3).
 *
 * Separate from the counts themselves, which are in the writable user DB — the
 * same split the reader makes between `preferences.ts` (what changes the query)
 * and `display.ts` (what changes only the drawing). Nothing here is history, so
 * nothing here belongs in the ledger.
 *
 * **Not built yet, and deliberately not faked:**
 *
 * - **Volume-button counting** (§6.3, Android first) needs a native key-event
 *   listener; there is no Expo module for it, so it is a config plugin of its
 *   own. A dead switch would be worse than none.
 * - **The optional tap sound** needs an audio asset that has not been made. The
 *   toggle lands with the sound.
 *
 * What *is* here is the achievable half of "count with the screen off": the
 * screen is held awake while a sitting is open, so a long tasbih is not
 * interrupted by the display sleeping. True eyes-closed counting arrives with
 * the volume buttons.
 */

import { useCallback } from 'react';
import { useMMKVBoolean } from 'react-native-mmkv';

import { kv, KV_KEYS } from '@/storage/kv';

export interface CounterSettings {
  /** Light impact on every tap, success pattern at the target. On by default. */
  haptics: boolean;
  setHaptics: (next: boolean) => void;
  /** Hold the screen on while a sitting is open. Off by default — it costs battery. */
  keepAwake: boolean;
  setKeepAwake: (next: boolean) => void;
}

export function useCounterSettings(): CounterSettings {
  const [haptics, setStoredHaptics] = useMMKVBoolean(KV_KEYS.dhikrHaptics, kv);
  const [keepAwake, setStoredKeepAwake] = useMMKVBoolean(KV_KEYS.dhikrKeepAwake, kv);

  return {
    haptics: haptics ?? true,
    setHaptics: useCallback((next: boolean) => setStoredHaptics(next), [setStoredHaptics]),
    keepAwake: keepAwake ?? false,
    setKeepAwake: useCallback((next: boolean) => setStoredKeepAwake(next), [setStoredKeepAwake]),
  };
}

/**
 * The dhikr the counter should open on when the tab is tapped.
 *
 * The Dhikr tab's root is the list, but re-tapping the active tab pops to that
 * root (`NAVIGATION.md`, consequence 5), so without this a user mid-sitting who
 * taps Dhikr twice loses their place. Written when a counter opens, read by the
 * list to offer resuming.
 */
export function rememberLastDhikr(id: string): void {
  kv.set(KV_KEYS.dhikrLastOpened, id);
}

export function lastDhikrId(): string | null {
  return kv.getString(KV_KEYS.dhikrLastOpened) ?? null;
}
