/**
 * How the counter feels (spec §6.3).
 *
 * Separate from the counts themselves, which are in the writable user DB — the
 * same split the reader makes between `preferences.ts` (what changes the query)
 * and `display.ts` (what changes only the drawing). Nothing here is history, so
 * nothing here belongs in the ledger.
 *
 * **Do not add a wake lock or a volume-button listener here.** Both were once
 * specified and both are struck; the note at the end of §6.3 has the reasons.
 * The short version: this app is also a Quran player, so a volume press has to
 * change the volume, and a screen held bright so it can be ignored is the
 * opposite of counting with it off.
 *
 * The optional tap sound of §6.3 is still wanted. It lands with the audio asset
 * it needs, and its toggle lands with it — a switch for a sound that does not
 * exist is worse than no switch.
 */

import { useCallback } from 'react';
import { useMMKVBoolean } from 'react-native-mmkv';

import { kv, KV_KEYS } from '@/storage/kv';

export interface CounterSettings {
  /** Light impact on every tap, success pattern at the target. On by default. */
  haptics: boolean;
  setHaptics: (next: boolean) => void;
}

export function useCounterSettings(): CounterSettings {
  const [haptics, setStoredHaptics] = useMMKVBoolean(KV_KEYS.dhikrHaptics, kv);

  return {
    haptics: haptics ?? true,
    setHaptics: useCallback((next: boolean) => setStoredHaptics(next), [setStoredHaptics]),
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
